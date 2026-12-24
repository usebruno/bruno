const path = require('path');
const { getMocksDirPath } = require('@usebruno/mock-server');
const chalk = require('chalk');
const {
  createTable,
  exitWithError,
  formatMockSource,
  formatPort,
  getMockSource,
  getRouteTable,
  loadWorkspaceMocks,
  resolveWorkspacePath,
  stripControlCharacters
} = require('../../utils/mock');

const command = 'list';
const desc = 'List the mock servers in a workspace';

const builder = (yargs) => {
  return yargs
    .option('workspace-path', {
      type: 'string',
      description: 'Path to the workspace (defaults to the nearest folder with a workspace.yml)'
    })
    .option('json', {
      alias: 'j',
      type: 'boolean',
      default: false,
      description: 'Print the mock servers as JSON'
    })
    .example('$0 mock list', 'List the mock servers in the current workspace')
    .example('$0 mock list --json', 'Print the mock servers as JSON');
};

const handler = (argv) => {
  try {
    const workspacePath = resolveWorkspacePath(argv.workspacePath);
    const mocks = loadWorkspaceMocks(workspacePath);
    const readableMocks = mocks
      .filter((mock) => !mock.error)
      .map((mock) => ({ ...mock, routeCount: getRouteTable(mock.instance.uid, workspacePath).length }));

    mocks
      .filter((mock) => mock.error)
      .forEach((mock) => console.error(chalk.yellow(stripControlCharacters(`Skipped unreadable mock file ${mock.pathname}: ${mock.error.message}`, { keepLineBreaks: true }))));

    if (argv.json) {
      console.log(JSON.stringify(readableMocks.map((mock) => ({
        name: mock.instance.name,
        filePath: mock.pathname,
        port: mock.configuredPort,
        delay: mock.instance.globalDelay,
        source: getMockSource(mock.instance),
        routeCount: mock.routeCount
      })), null, 2));
      return;
    }

    if (!readableMocks.length) {
      console.log(`No mock servers found in ${getMocksDirPath(workspacePath)}`);
      return;
    }

    const table = createTable(['Name', 'Port', 'Routes', 'Source', 'File']);
    readableMocks.forEach((mock) => table.push([
      chalk.bold(stripControlCharacters(mock.instance.name)),
      formatPort(mock.configuredPort),
      mock.routeCount,
      formatMockSource(mock.instance, workspacePath),
      chalk.dim(stripControlCharacters(path.relative(workspacePath, mock.pathname)))
    ]));
    console.log(table.toString());
  } catch (error) {
    exitWithError(error, { json: argv.json });
  }
};

module.exports = { command, desc, builder, handler };
