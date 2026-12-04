const path = require('path');
const { getMocksDirPath } = require('@usebruno/mock-server');
const { theme } = require('../../utils/theme');
const {
  createTable,
  exitWithError,
  formatMockSource,
  formatPort,
  getMockSource,
  loadWorkspaceMocks,
  resolveWorkspacePath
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
    const readableMocks = mocks.filter((mock) => !mock.error);

    mocks
      .filter((mock) => mock.error)
      .forEach((mock) => console.error(theme.warning(`Skipped unreadable mock file ${mock.pathname}: ${mock.error.message}`)));

    if (argv.json) {
      console.log(JSON.stringify(readableMocks.map((mock) => ({
        name: mock.instance.name,
        file: mock.pathname,
        port: mock.configuredPort,
        delay: mock.instance.globalDelay,
        source: getMockSource(mock.instance),
        routeCount: mock.responses.length
      })), null, 2));
      return;
    }

    if (!readableMocks.length) {
      console.log(`No mock servers found in ${getMocksDirPath(workspacePath)}`);
      return;
    }

    const table = createTable(['Name', 'Port', 'Routes', 'Source', 'File']);
    readableMocks.forEach((mock) => table.push([
      theme.strong(mock.instance.name),
      formatPort(mock.configuredPort),
      mock.responses.length,
      formatMockSource(mock.instance, workspacePath),
      theme.muted(path.relative(workspacePath, mock.pathname))
    ]));
    console.log(table.toString());
  } catch (error) {
    exitWithError(error, { json: argv.json });
  }
};

module.exports = { command, desc, builder, handler };
