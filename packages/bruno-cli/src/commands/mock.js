const run = require('./mock/run');
const list = require('./mock/list');
const get = require('./mock/get');
const create = require('./mock/create');
const sync = require('./mock/sync');
const del = require('./mock/delete');

const command = 'mock <command>';
const desc = 'Create, run and manage the mock servers in a workspace';

const builder = (yargs) => {
  return yargs
    .command(run)
    .command(list)
    .command(get)
    .command(create)
    .command(sync)
    .command(del)
    .demandCommand(1, 'Please specify a mock command, e.g. "run"');
};

module.exports = { command, desc, builder };
