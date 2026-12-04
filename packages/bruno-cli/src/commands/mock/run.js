const {
  mockServer,
  buildRouteMapFromMockResponses,
  routeMapToRouteTable
} = require('@usebruno/mock-server');
const { EXIT_STATUS } = require('../../constants');
const { theme } = require('../../utils/theme');
const {
  createMockCommandError,
  exitWithError,
  formatRouteTable,
  formatStatusCode,
  resolveMock
} = require('../../utils/mock');

const command = 'run <mock>';
const desc = 'Start a mock server and log the requests it receives';

const DEFAULT_PORT = 4000;
const DEFAULT_HOST = '127.0.0.1';
const REQUEST_LOG_CHANNEL = 'main:mock-server-request-log-batch';
const ALL_INTERFACES_HOSTS = ['0.0.0.0', '::'];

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
      description: 'Delay every response by this many milliseconds (overrides the mock file)'
    })
    .option('host', {
      type: 'string',
      default: DEFAULT_HOST,
      description: 'Address to listen on; use 0.0.0.0 to accept connections from other machines or containers'
    })
    .option('workspace-path', {
      type: 'string',
      description: 'Path to the workspace (defaults to the nearest folder with a workspace.yml)'
    })
    .example('$0 mock run orders-api', 'Start the orders-api mock server on the port in its file')
    .example('$0 mock run orders-api --port 4001', 'Start on port 4001, failing if it is busy')
    .example('$0 mock run orders-api --port auto', 'Start on the first free port')
    .example('$0 mock run orders-api --delay 500', 'Delay every response by 500 ms')
    .example('$0 mock run orders-api --host 0.0.0.0', 'Accept connections from other machines or containers');
};

const parsePortOption = (value) => {
  if (value === undefined || value === 'auto') {
    return value;
  }

  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw createMockCommandError(`Invalid port "${value}". Use a number from 1 to 65535, or auto.`, EXIT_STATUS.ERROR_GENERIC);
  }
  return port;
};

const parseDelayOption = (value) => {
  if (value === undefined) {
    return undefined;
  }

  if (!Number.isInteger(value) || value < 0) {
    throw createMockCommandError('Invalid delay. Use a whole number of milliseconds, 0 or more.', EXIT_STATUS.ERROR_GENERIC);
  }
  return value;
};

const resolvePort = async (portOption, configuredPort) => {
  if (portOption === 'auto') {
    return mockServer.suggestPort(configuredPort || DEFAULT_PORT);
  }

  if (portOption || configuredPort) {
    return portOption || configuredPort;
  }

  const port = await mockServer.suggestPort(DEFAULT_PORT);
  if (port !== DEFAULT_PORT) {
    console.warn(theme.warning(`Port ${DEFAULT_PORT} is in use, using ${port}`));
  }
  return port;
};

const formatUrl = (host, port) => {
  if (ALL_INTERFACES_HOSTS.includes(host)) {
    return `http://localhost:${port}`;
  }
  return host.includes(':') ? `http://[${host}]:${port}` : `http://${host}:${port}`;
};

const describeMiss = (matchTrace) => {
  if (matchTrace?.failureReason === 'no_rule_match') {
    return 'no response rules matched';
  }
  return 'no route matched';
};

const formatLogEntry = (entry) => {
  const parts = [
    theme.muted(new Date(entry.timestamp).toTimeString().slice(0, 8)),
    theme.method(entry.method),
    entry.path,
    formatStatusCode(entry.statusCode),
    entry.matched ? entry.matchedMockResponseName : theme.warning(describeMiss(entry.matchTrace))
  ];

  if (entry.error) {
    parts.push(theme.danger(entry.error));
  }
  parts.push(theme.muted(`${entry.duration}ms`));

  return parts.filter(Boolean).join('  ');
};

const stopOnSignal = (mockServerUid) => {
  let stopping = false;

  const onSignal = async () => {
    if (stopping) {
      process.exit(0);
    }
    stopping = true;
    console.log(theme.muted('\nStopping mock server...'));
    await mockServer.stop(mockServerUid);
    process.exit(0);
  };

  process.on('SIGINT', onSignal);
  process.on('SIGTERM', onSignal);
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
    globalDelay = delayOption ?? mock.instance.globalDelay;
  } catch (error) {
    exitWithError(error);
  }

  const { instance, workspacePath } = mock;

  mockServer.setEmitter((channel, data) => {
    if (channel === REQUEST_LOG_CHANNEL) {
      data.entries.forEach((entry) => console.log(formatLogEntry(entry)));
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
      globalDelay
    });
  } catch (error) {
    const exitCode = error.code === 'PORT_IN_USE' ? EXIT_STATUS.ERROR_PORT_IN_USE : EXIT_STATUS.ERROR_GENERIC;
    exitWithError(createMockCommandError(error.message, exitCode));
  }

  stopOnSignal(instance.uid);

  const routes = routeMapToRouteTable(buildRouteMapFromMockResponses({ mockServerUid: instance.uid, workspacePath }));

  console.log(theme.success(`Mock server "${instance.name}" running at ${formatUrl(argv.host, port)}`));
  if (ALL_INTERFACES_HOSTS.includes(argv.host)) {
    console.log(theme.muted(`Listening on all interfaces (${argv.host})`));
  }
  if (globalDelay) {
    console.log(theme.muted(`Responses delayed by ${globalDelay} ms`));
  }
  console.log(routes.length ? formatRouteTable(routes) : theme.warning('No routes defined; every request will get a 404'));
  console.log(theme.muted('Press Ctrl+C to stop'));
};

module.exports = { command, desc, builder, handler };
