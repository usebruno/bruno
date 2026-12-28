const path = require('path');
const { runCli } = require('../helpers/run-cli');

const TEST_TIMEOUT = 60000;
const CLI_EXIT_TIMEOUT = 20000;
const FIXTURE_DIR = path.join(__dirname, 'fixtures', 'workspace');

const homeEnv = (homeDir) => ({ HOME: homeDir, USERPROFILE: homeDir, SNAP_REAL_HOME: homeDir });

const runMockCli = (args, cwd, env = homeEnv(path.join(cwd, '.home'))) => runCli(args, cwd, env, { timeoutMs: CLI_EXIT_TIMEOUT });

module.exports = {
  FIXTURE_DIR,
  TEST_TIMEOUT,
  homeEnv,
  runMockCli
};
