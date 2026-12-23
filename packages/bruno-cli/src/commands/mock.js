const run = require('./mock/run');
const list = require('./mock/list');
const get = require('./mock/get');

const command = 'mock <command>';
const desc = 'Run and inspect the mock servers in a workspace';

const builder = (yargs) => {
  return yargs
    .command(run)
    .command(list)
    .command(get)
    .demandCommand(1, 'Please specify a mock command, e.g. "run"');
};

module.exports = { command, desc, builder };
