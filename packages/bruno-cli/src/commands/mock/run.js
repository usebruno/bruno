const fs = require('fs');
const path = require('path');
const {
  ALL_INTERFACES_HOSTS,
  DEFAULT_MOCK_SERVER_PORT,
  LOCALHOST_IPV4,
  mockServer,
  buildRouteMapFromMockResponses,
  invalidateMockServerFile,
  routeMapToRouteTable
} = require('@usebruno/mock-server');
const { MOCK_SERVER_DELAY_MAX_MS } = require('@usebruno/common').utils;
const { EXIT_STATUS } = require('../../constants');
const chalk = require('chalk');
const {
  createMockCommandError,
  exitWithError,
  formatMockUrl,
  formatRouteTable,
  getMockFileDelay,
  parseDelayOption,
  parsePortOption,
  resolveMock
} = require('../../utils/mock');
const { formatLogEntry } = require('../../utils/mock-log');

const command = 'run <mock>';
const desc = 'Start a mock server and log the requests it receives';

const REQUEST_LOG_CHANNEL = 'main:mock-server-request-log-batch';
const WATCH_DEBOUNCE_MS = 150;
const STDOUT_FLUSH_TIMEOUT_MS = 2000;

const builder = (yargs) => {
  return yargs
    .positional('mock', {
      type: 'string',
      description: 'Mock server name, or the path to its .yml file'
    })
    .option('port', {
      type: 'string',
      description: 'Port to listen on, or "auto" for the first free port (defaults to the port in the mock file)'
    })
    .option('delay', {
      type: 'number',
      description: `Delay every response by this many milliseconds, 0 to ${MOCK_SERVER_DELAY_MAX_MS} (overrides the mock file)`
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
      type: 'boolean',
      default: false,
      description: 'Reload the routes when the mock file changes'
    })
    .option('verbose', {
      type: 'boolean',
      default: false,
      description: 'Log each request\'s headers, query and body, with sensitive values redacted'
    })
    .example('$0 mock run orders-api', 'Start the orders-api mock server on the port in its file')
    .example('$0 mock run orders-api --port 4001', 'Start on port 4001, failing if it is busy')
    .example('$0 mock run orders-api --port auto', 'Start on the first free port')
    .example('$0 mock run orders-api --delay 500', 'Delay every response by 500 ms')
    .example('$0 mock run orders-api --host 0.0.0.0', 'Accept connections from other machines or containers')
    .example('$0 mock run orders-api --watch', 'Reload the routes whenever the mock file is saved')
    .example('$0 mock run orders-api --verbose', 'Also log request headers, query and body');
};

const resolvePort = async (portOption, configuredPort) => {
  if (portOption === 'auto') {
    return mockServer.suggestPort(configuredPort || DEFAULT_MOCK_SERVER_PORT);
  }

  if (portOption || configuredPort) {
    return portOption || configuredPort;
  }

  const port = await mockServer.suggestPort(DEFAULT_MOCK_SERVER_PORT);
  if (port !== DEFAULT_MOCK_SERVER_PORT) {
    console.warn(chalk.yellow(`Port ${DEFAULT_MOCK_SERVER_PORT} is in use, using ${port}`));
  }
  return port;
};

const getRouteTable = (mockServerUid, workspacePath) => (
  routeMapToRouteTable(buildRouteMapFromMockResponses({ mockServerUid, workspacePath }))
);

const printRouteTable = (routes) => {
  console.log(routes.length ? formatRouteTable(routes) : chalk.yellow('No routes defined; every request will get a 404'));
};

const watchMockFile = ({ pathname, mockServerUid, workspacePath }) => {
  const filename = path.basename(pathname);
  let reloadTimer = null;

  const reload = async () => {
    reloadTimer = null;
    if (!fs.existsSync(pathname)) {
      console.warn(chalk.yellow(`${filename} was removed; keeping the current routes`));
      return;
    }

    invalidateMockServerFile(pathname);
    try {
      await mockServer.refreshRoutes(mockServerUid, { mockServerUid, workspacePath });
      console.log(chalk.green(`Reloaded ${filename}`));
      printRouteTable(getRouteTable(mockServerUid, workspacePath));
    } catch (error) {
      console.warn(chalk.yellow(`Could not reload ${filename}, keeping the current routes: ${error.message}`));
    }
  };

  const watcher = fs.watch(path.dirname(pathname), (_eventType, changedFile) => {
    if (changedFile && changedFile.toString() !== filename) {
      return;
    }
    clearTimeout(reloadTimer);
    reloadTimer = setTimeout(reload, WATCH_DEBOUNCE_MS);
  });

  watcher.on('error', (error) => {
    clearTimeout(reloadTimer);
    watcher.close();
    console.warn(chalk.yellow(`Stopped watching ${filename} (${error.message}); the mock server keeps running. Restart bru mock run to watch it again.`));
  });

  return {
    close: () => {
      clearTimeout(reloadTimer);
      watcher.close();
    }
  };
};

const flushStdout = () => new Promise((resolve) => {
  if (!process.stdout.writableLength) {
    resolve();
    return;
  }
  setTimeout(resolve, STDOUT_FLUSH_TIMEOUT_MS).unref();
  process.stdout.write('', () => resolve());
});

const stopOnSignal = (mockServerUid, getWatcher) => {
  let stopping = false;

  const onSignal = async () => {
    if (stopping) {
      process.exit(0);
    }
    stopping = true;
    console.log(chalk.dim('\nStopping mock server...'));
    getWatcher()?.close();
    await mockServer.stop(mockServerUid);
    await flushStdout();
    process.exit(0);
  };

  process.on('SIGINT', onSignal);
  process.on('SIGTERM', onSignal);
  process.on('SIGHUP', onSignal);
};

const handler = async (argv) => {
  let mock;
  let port;
  let globalDelay;

  try {
    const portOption = parsePortOption(argv.port);
    const delayOption = parseDelayOption(argv.delay);
    mock = resolveMock(argv.mock, argv.workspacePath);
    port = await resolvePort(portOption, mock.configuredPort);
    globalDelay = delayOption ?? getMockFileDelay(mock);
  } catch (error) {
    exitWithError(error);
  }

  const { instance, workspacePath } = mock;

  mockServer.setEmitter((channel, data) => {
    if (channel === REQUEST_LOG_CHANNEL) {
      const lines = data.entries.map((entry) => formatLogEntry(entry, { verbose: argv.verbose }));
      process.stdout.write(`${lines.join('\n')}\n`);
    }
  });

  process.stdout.on('error', (error) => {
    if (error.code !== 'EPIPE') {
      throw error;
    }
  });

  try {
    await mockServer.start({
      mockServerUid: instance.uid,
      serverName: instance.name,
      sourceType: instance.sourceType,
      collectionPath: instance.collectionPathname,
      specPath: instance.specPath,
      workspacePath,
      port,
      host: argv.host,
      globalDelay,
      logRequestDetails: argv.verbose,
      retainLog: false,
      startedBy: 'cli'
    });
  } catch (error) {
    const isInUse = error.code === 'PORT_IN_USE' || error.code === 'ALREADY_RUNNING';
    const exitCode = isInUse ? EXIT_STATUS.ERROR_PORT_IN_USE : EXIT_STATUS.ERROR_GENERIC;
    exitWithError(createMockCommandError(error.message, exitCode));
  }

  let watcher = null;
  stopOnSignal(instance.uid, () => watcher);

  console.log(`${chalk.green(`Mock server "${instance.name}" running at`)} ${chalk.cyan(formatMockUrl(argv.host, port))}`);
  if (ALL_INTERFACES_HOSTS.includes(argv.host)) {
    console.log(chalk.dim(`Listening on all interfaces (${argv.host})`));
  }
  if (globalDelay) {
    console.log(chalk.dim(`Responses delayed by ${globalDelay} ms`));
  }
  printRouteTable(getRouteTable(instance.uid, workspacePath));
  if (argv.watch) {
    watcher = watchMockFile({ pathname: mock.pathname, mockServerUid: instance.uid, workspacePath });
    console.log(chalk.dim(`Watching ${path.basename(mock.pathname)} for route changes (port and delay changes need a restart)`));
  }
  console.log(chalk.dim('Press Ctrl+C to stop'));
};

module.exports = { command, desc, builder, handler };
