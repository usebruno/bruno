const path = require('path');
const chalk = require('chalk');
const {
  exitWithError,
  formatMockSource,
  formatPort,
  formatRouteTable,
  getMockSource,
  getRouteTable,
  resolveMock,
  stripControlCharacters
} = require('../../utils/mock');

const command = 'info <mock>';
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
      alias: 'j',
      type: 'boolean',
      default: false,
      description: 'Print the mock server as JSON'
    })
    .example('$0 mock info orders-api', 'Show the orders-api mock server')
    .example('$0 mock info mocks/orders-api.yml --json', 'Print a mock server as JSON');
};

const handler = (argv) => {
  try {
    const mock = resolveMock(argv.mock, argv.workspacePath);
    const { instance, workspacePath } = mock;
    const routes = getRouteTable(instance.uid, workspacePath);

    if (argv.json) {
      console.log(JSON.stringify({
        name: instance.name,
        filePath: mock.pathname,
        port: mock.configuredPort,
        delay: instance.globalDelay,
        source: getMockSource(instance),
        routes
      }, null, 2));
      return;
    }

    console.log(chalk.bold(stripControlCharacters(instance.name)) + '\n');
    console.log(`  ${chalk.dim('Path')}    ${chalk.dim(stripControlCharacters(path.relative(workspacePath, mock.pathname)))}`);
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
