const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  ALL_INTERFACES_HOSTS,
  AUTOMATIC_PORT,
  DEFAULT_MOCK_SERVER_PORT,
  LOCALHOST_IPV4,
  mockServer,
  invalidateMockServerFile
} = require('@usebruno/mock-server');
const { EXIT_STATUS } = require('../../constants');
const chalk = require('chalk');
const {
  createMockCommandError,
  exitWithError,
  formatMockUrl,
  formatRouteTable,
  getRouteTable,
  parseDelayOption,
  parseHostOption,
  parsePortOption,
  resolveMock,
  stripControlCharacters
} = require('../../utils/mock');
const { formatLogEntry } = require('../../utils/mock-log');

const command = 'run <mock>';
const desc = 'Start a mock server and log the requests it receives';

const REQUEST_LOG_CHANNEL = 'main:mock-server-request-log-batch';
const WATCH_DEBOUNCE_MS = 150;
const STDOUT_FLUSH_TIMEOUT_MS = 2000;
const MAX_PENDING_OUTPUT_BYTES = 1024 * 1024;

const builder = (yargs) => {
  return yargs
    .positional('mock', {
      type: 'string',
      description: 'Mock server name, or the path to its .yml file'
    })
    .option('port', {
      alias: 'p',
      type: 'string',
      description: 'Port to listen on, or "auto" for any free port (defaults to the port in the mock file, else 4000, or any free port when 4000 is busy)'
    })
    .option('delay', {
      alias: 'd',
      type: 'string',
      description: 'Delay every response by this many milliseconds (overrides the mock file)'
    })
    .option('host', {
      type: 'string',
      default: LOCALHOST_IPV4,
      description: 'Address to listen on; use 0.0.0.0 to accept connections from other machines or containers'
    })
    .option('workspace-path', {
      type: 'string',
      description: 'Path to the workspace (defaults to the nearest folder with a workspace.yml)'
    })
    .option('watch', {
      alias: 'w',
      type: 'boolean',
      default: false,
      description: 'Reload the routes when the mock file changes'
    })
    .option('verbose', {
      alias: 'v',
      type: 'boolean',
      default: false,
      description: 'Log each request\'s headers, query, body and which response rules passed or failed, with sensitive values redacted'
    })
    .example('$0 mock run orders-api', 'Start the orders-api mock server on the port in its file')
    .example('$0 mock run orders-api --port 4001', 'Start on port 4001, failing if it is busy')
    .example('$0 mock run orders-api --port auto', 'Start on any free port')
    .example('$0 mock run orders-api --delay 500', 'Delay every response by 500 ms')
    .example('$0 mock run orders-api --host 0.0.0.0', 'Accept connections from other machines or containers')
    .example('$0 mock run orders-api --watch', 'Reload the routes whenever the mock file is saved')
    .example('$0 mock run orders-api --verbose', 'Also log request headers, query, body and rule results');
};

const resolvePort = (portOption, configuredPort) => {
  if (portOption || configuredPort) {
    return { port: portOption || configuredPort, fallsBackToAutomaticPort: false };
  }
  return { port: DEFAULT_MOCK_SERVER_PORT, fallsBackToAutomaticPort: true };
};

const startOnPort = async (options, { port, fallsBackToAutomaticPort }) => {
  try {
    return (await mockServer.start({ ...options, port })).port;
  } catch (error) {
    if (!fallsBackToAutomaticPort || error.code !== 'PORT_IN_USE') {
      throw error;
    }
    return (await mockServer.start({ ...options, port: AUTOMATIC_PORT })).port;
  }
};

const printRouteTable = (routes) => {
  console.log(routes.length ? formatRouteTable(routes) : chalk.yellow('No routes defined; every request will get a 404'));
};

const watchMockFile = ({ pathname, mockServerUid, workspacePath }) => {
  const filename = path.basename(pathname);
  const displayName = stripControlCharacters(filename);
  let reloadTimer = null;

  const reload = async () => {
    reloadTimer = null;
    if (!fs.existsSync(pathname)) {
      console.warn(chalk.yellow(`${displayName} was removed; keeping the current routes`));
      return;
    }

    invalidateMockServerFile(pathname);
    try {
      await mockServer.refreshRoutes(mockServerUid, { mockServerUid, workspacePath });
      console.log(chalk.green(`Reloaded ${displayName}`));
      printRouteTable(getRouteTable(mockServerUid, workspacePath));
    } catch (error) {
      console.warn(chalk.yellow(`Could not reload ${displayName}, keeping the current routes: ${stripControlCharacters(error.message, { keepLineBreaks: true })}`));
    }
  };

  let watcher;
  try {
    watcher = fs.watch(path.dirname(pathname), (_eventType, changedFile) => {
      if (changedFile && changedFile.toString() !== filename) {
        return;
      }
      clearTimeout(reloadTimer);
      reloadTimer = setTimeout(reload, WATCH_DEBOUNCE_MS);
    });
  } catch (error) {
    console.warn(chalk.yellow(`Could not watch ${displayName} (${error.message}); the mock server keeps running without reloading. Restart bru mock run to watch it again.`));
    return null;
  }

  watcher.on('error', (error) => {
    clearTimeout(reloadTimer);
    watcher.close();
    console.warn(chalk.yellow(`Stopped watching ${displayName} (${error.message}); the mock server keeps running. Restart bru mock run to watch it again.`));
  });

  return {
    close: () => {
      clearTimeout(reloadTimer);
      watcher.close();
    }
  };
};

// Writes to a pipe nobody reads never drain, so the wait for them is bounded.
const flushStdout = () => new Promise((resolve) => {
  if (!process.stdout.writableLength) {
    resolve();
    return;
  }
  setTimeout(resolve, STDOUT_FLUSH_TIMEOUT_MS).unref();
  process.stdout.write('', () => resolve());
});

const createLogWriter = () => {
  let droppedLines = 0;

  return (lines) => {
    if (process.stdout.writableLength > MAX_PENDING_OUTPUT_BYTES) {
      droppedLines += lines.length;
      return;
    }

    const dropped = droppedLines ? [chalk.yellow(`${droppedLines} request log lines were dropped because the output was not being read`)] : [];
    droppedLines = 0;
    process.stdout.write(`${[...dropped, ...lines].join('\n')}\n`);
  };
};

// Registered before the port is bound so a startup signal is not missed; also needed as Docker PID 1.
const stopOnSignal = () => {
  const stopping = { mockServerUid: null, watcher: null, signalled: false };

  const shutdown = async (signal) => {
    if (stopping.signalled) {
      // A second signal forces the exit, so report it as a signal exit (128 + signal number).
      process.exit(128 + os.constants.signals[signal]);
    }
    stopping.signalled = true;
    console.log(chalk.dim('\nStopping mock server...'));
    stopping.watcher?.close();
    if (stopping.mockServerUid) {
      await mockServer.stop(stopping.mockServerUid);
    }
    await flushStdout();
    process.exit(0);
  };

  ['SIGINT', 'SIGTERM', 'SIGHUP'].forEach((signal) => process.on(signal, () => shutdown(signal)));

  stopping.shutdown = shutdown;
  return stopping;
};

const handler = async (argv) => {
  const stopping = stopOnSignal();
  let mock;
  let host;
  let portChoice;
  let globalDelay;

  try {
    const portOption = parsePortOption(argv.port);
    const delayOption = parseDelayOption(argv.delay);
    host = parseHostOption(argv.host);
    mock = resolveMock(argv.mock, argv.workspacePath);
    portChoice = resolvePort(portOption, mock.configuredPort);
    globalDelay = delayOption ?? mock.instance.globalDelay;
  } catch (error) {
    return exitWithError(error);
  }

  const { instance, workspacePath } = mock;

  const writeLog = createLogWriter();
  mockServer.setEmitter((channel, data) => {
    if (channel === REQUEST_LOG_CHANNEL) {
      writeLog(data.entries.map((entry) => formatLogEntry(entry, { verbose: argv.verbose })));
    }
  });

  // `bru mock run | head` should end quietly once `head` exits, not keep the port or throw.
  process.stdout.on('error', (error) => {
    if (error.code !== 'EPIPE') {
      process.exitCode = EXIT_STATUS.ERROR_GENERIC;
      return;
    }
    if (!stopping.signalled) {
      stopping.shutdown();
    }
  });

  let port;
  try {
    port = await startOnPort({
      mockServerUid: instance.uid,
      serverName: instance.name,
      sourceType: instance.sourceType,
      collectionPath: instance.collectionPathname,
      specPath: instance.specPath,
      workspacePath,
      host,
      globalDelay,
      logRequestDetails: argv.verbose
    }, portChoice);
  } catch (error) {
    const exitCode = error.code === 'PORT_IN_USE' ? EXIT_STATUS.ERROR_PORT_IN_USE : EXIT_STATUS.ERROR_GENERIC;
    return exitWithError(createMockCommandError(error.message, exitCode));
  }

  stopping.mockServerUid = instance.uid;
  if (stopping.signalled) {
    return mockServer.stop(instance.uid);
  }

  const watcher = argv.watch ? watchMockFile({ pathname: mock.pathname, mockServerUid: instance.uid, workspacePath }) : null;
  stopping.watcher = watcher;

  if (portChoice.fallsBackToAutomaticPort && port !== DEFAULT_MOCK_SERVER_PORT) {
    console.warn(chalk.yellow(`Port ${DEFAULT_MOCK_SERVER_PORT} is in use, using ${port}`));
  }
  console.log(`${chalk.green(`Mock server "${stripControlCharacters(instance.name)}" running at`)} ${chalk.cyan(formatMockUrl(host, port))}`);
  if (ALL_INTERFACES_HOSTS.includes(host)) {
    console.log(chalk.dim(`Listening on all interfaces (${host})`));
  }
  if (globalDelay) {
    console.log(chalk.dim(`Responses delayed by ${globalDelay} ms`));
  }
  printRouteTable(getRouteTable(instance.uid, workspacePath));
  if (watcher) {
    console.log(chalk.dim(`Watching ${stripControlCharacters(path.basename(mock.pathname))} for route changes (port and delay changes need a restart)`));
  }
  console.log(chalk.dim('Press Ctrl+C to stop'));
};

module.exports = { command, desc, builder, handler };
