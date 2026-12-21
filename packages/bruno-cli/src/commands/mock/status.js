const os = require('os');
const path = require('path');
const { listRunStates } = require('@usebruno/mock-server');
const chalk = require('chalk');
const { createTable, exitWithError, formatMockUrl, getPathInside, stripControlCharacters } = require('../../utils/mock');

const command = 'status';
const desc = 'List the mock servers running on this machine';

const STARTED_BY_LABELS = {
  cli: 'CLI',
  app: 'App'
};

const builder = (yargs) => {
  return yargs
    .option('json', {
      type: 'boolean',
      default: false,
      description: 'Print the running mock servers as JSON'
    })
    .example('$0 mock status', 'Show every mock server running from bru mock run or the Bruno app');
};

const shortenHomePath = (filePath) => {
  const pathInsideHome = getPathInside(os.homedir(), filePath);
  return pathInsideHome ? path.join('~', pathInsideHome) : filePath;
};

const handler = async (argv) => {
  try {
    const states = await listRunStates();

    if (argv.json) {
      console.log(JSON.stringify(states.map((state) => ({
        name: state.name,
        url: formatMockUrl(state.host, state.port),
        port: state.port,
        host: state.host,
        pid: state.pid,
        startedBy: state.startedBy,
        startedAt: state.startedAt,
        mockFile: state.mockFile
      })), null, 2));
      return;
    }

    if (!states.length) {
      console.log('No mock servers are running');
      return;
    }

    const table = createTable(['Name', 'URL', 'Started by', 'PID', 'Started', 'Mock file']);
    states.forEach((state) => table.push([
      chalk.bold(stripControlCharacters(state.name)),
      chalk.cyan(formatMockUrl(state.host, state.port)),
      STARTED_BY_LABELS[state.startedBy] || stripControlCharacters(state.startedBy),
      state.pid,
      new Date(state.startedAt).toLocaleString(),
      chalk.dim(stripControlCharacters(shortenHomePath(state.mockFile)))
    ]));
    console.log(table.toString());
  } catch (error) {
    exitWithError(error, { json: argv.json });
  }
};

module.exports = { command, desc, builder, handler };
