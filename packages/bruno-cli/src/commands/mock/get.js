const path = require('path');
const { buildRouteMapFromMockResponses, routeMapToRouteTable } = require('@usebruno/mock-server');
const chalk = require('chalk');
const { exitWithError, formatMockSource, formatPort, formatRouteTable, getMockSource, resolveMock } = require('../../utils/mock');

const command = 'get <mock>';
const desc = 'Show a mock server\'s settings and routes';

const builder = (yargs) => {
  return yargs
    .positional('mock', {
      type: 'string',
      description: 'Mock server name, or the path to its .yml file'
    })
    .option('workspace-path', {
      type: 'string',
      description: 'Path to the workspace (defaults to the nearest folder with a workspace.yml)'
    })
    .option('json', {
      type: 'boolean',
      default: false,
      description: 'Print the mock server as JSON'
    })
    .example('$0 mock get orders-api', 'Show the orders-api mock server')
    .example('$0 mock get mocks/orders-api.yml --json', 'Print a mock server as JSON');
};

const handler = (argv) => {
  try {
    const mock = resolveMock(argv.mock, argv.workspacePath);
    const { instance, workspacePath } = mock;
    const routes = routeMapToRouteTable(buildRouteMapFromMockResponses({ mockServerUid: instance.uid, workspacePath }));

    if (argv.json) {
      console.log(JSON.stringify({
        name: instance.name,
        file: mock.pathname,
        port: mock.configuredPort,
        delay: instance.globalDelay,
        source: getMockSource(instance),
        routes
      }, null, 2));
      return;
    }

    console.log(chalk.bold(instance.name));
    console.log(`  ${chalk.dim('File')}    ${chalk.dim(path.relative(workspacePath, mock.pathname))}`);
    console.log(`  ${chalk.dim('Port')}    ${formatPort(mock.configuredPort)}`);
    console.log(`  ${chalk.dim('Delay')}   ${instance.globalDelay} ms`);
    console.log(`  ${chalk.dim('Source')}  ${formatMockSource(instance, workspacePath)}`);

    if (!routes.length) {
      console.log(chalk.dim('\nNo routes'));
      return;
    }

    console.log('\n' + formatRouteTable(routes));
  } catch (error) {
    exitWithError(error, { json: argv.json });
  }
};

module.exports = { command, desc, builder, handler };
