const list = require('./mock/list');
const get = require('./mock/get');

const command = 'mock <command>';
const desc = 'Inspect the mock servers in a workspace';

const builder = (yargs) => {
  return yargs
    .command(list)
    .command(get)
    .demandCommand(1, 'Please specify a mock command, e.g. "list"');
};

module.exports = { command, desc, builder };
