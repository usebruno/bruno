const fs = require('fs');
const path = require('path');
const { setTimeout: sleep } = require('node:timers/promises');
const { getRunState, isProcessAlive, listRunStates, removeRunState } = require('@usebruno/mock-server');
const { EXIT_STATUS } = require('../../constants');
const { theme } = require('../../utils/theme');
const { createMockCommandError, exitWithError, isMockFilePathReference, resolveWorkspacePath } = require('../../utils/mock');
const { findWorkspacePath } = require('../../utils/workspace');

const command = 'stop [mock]';
const desc = 'Stop a mock server started with bru mock run';

const DEFAULT_TIMEOUT_SECONDS = 10;
const POLL_INTERVAL_MS = 100;
const FORCED_EXIT_TIMEOUT_MS = 2000;

const builder = (yargs) => {
  return yargs
    .positional('mock', {
      type: 'string',
      description: 'Mock server name, or the path to its .yml file'
    })
    .option('all', {
      type: 'boolean',
      default: false,
      description: 'Stop every mock server started with bru mock run'
    })
    .option('timeout', {
      type: 'number',
      default: DEFAULT_TIMEOUT_SECONDS,
      description: 'Seconds to wait for a clean stop before forcing it'
    })
    .option('workspace-path', {
      type: 'string',
      description: 'Path to the workspace (defaults to the nearest folder with a workspace.yml)'
    })
    .option('json', {
      type: 'boolean',
      default: false,
      description: 'Print the result as JSON'
    })
    .example('$0 mock stop orders-api', 'Stop the orders-api mock server')
    .example('$0 mock stop --all', 'Stop every mock server started with bru mock run');
};

const waitForExit = async (pid, timeoutMs) => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (!isProcessAlive(pid)) {
      return true;
    }
    await sleep(POLL_INTERVAL_MS);
  }
  return !isProcessAlive(pid);
};

const sendSignal = (pid, signal) => {
  try {
    process.kill(pid, signal);
  } catch (error) {
    if (error.code !== 'ESRCH') {
      throw error;
    }
  }
};

const stopRunState = async (state, timeoutMs) => {
  const result = { name: state.name, wasRunning: true, pid: state.pid, port: state.port };

  if (state.startedBy === 'app') {
    return { ...result, stopped: false, reason: 'running in the Bruno app; stop it there' };
  }

  try {
    sendSignal(state.pid, 'SIGTERM');
    let forced = false;
    if (!(await waitForExit(state.pid, timeoutMs))) {
      forced = true;
      sendSignal(state.pid, 'SIGKILL');
      await waitForExit(state.pid, FORCED_EXIT_TIMEOUT_MS);
    }

    removeRunState(state.mockFile, state.pid);
    return { ...result, stopped: true, forced };
  } catch (error) {
    return { ...result, stopped: false, failed: true, reason: `still running; stopping it failed: ${error.message}` };
  }
};

const describeResult = (result) => {
  if (!result.wasRunning) {
    return theme.muted(`Mock server "${result.name}" is not running`);
  }
  if (!result.stopped) {
    return theme.warning(`Mock server "${result.name}" is ${result.reason}`);
  }
  const how = result.forced ? ' (forced after the timeout)' : '';
  return theme.success(`Stopped mock server "${result.name}" (pid ${result.pid}, port ${result.port})${how}`);
};

const toRealPath = (target) => (target && fs.existsSync(target) ? fs.realpathSync.native(target) : target);

const findStatesByName = async (name, workspacePathOption) => {
  const target = name.toLowerCase();
  const matches = (await listRunStates()).filter((state) => (
    state.name?.toLowerCase() === target || path.parse(state.mockFile).name.toLowerCase() === target
  ));

  if (!workspacePathOption && matches.length < 2) {
    return matches;
  }

  const workspacePath = toRealPath(workspacePathOption ? resolveWorkspacePath(workspacePathOption) : findWorkspacePath(process.cwd()));
  const inWorkspace = matches.filter((state) => toRealPath(state.workspacePath) === workspacePath);
  if (inWorkspace.length === 1 || (workspacePathOption && !inWorkspace.length)) {
    return inWorkspace;
  }

  throw createMockCommandError(
    `More than one running mock server is named "${name}" (${matches.map((state) => state.mockFile).join(', ')}). Stop it by its file path.`,
    EXIT_STATUS.ERROR_GENERIC
  );
};

const getTargets = async (argv) => {
  if (argv.all && argv.mock) {
    throw createMockCommandError('Name a mock server or pass --all, not both.', EXIT_STATUS.ERROR_GENERIC);
  }
  if (argv.all) {
    return { states: await listRunStates() };
  }
  if (!argv.mock) {
    throw createMockCommandError('Name a mock server to stop, or pass --all.', EXIT_STATUS.ERROR_GENERIC);
  }

  if (isMockFilePathReference(argv.mock)) {
    const pathname = path.resolve(argv.mock);
    const state = await getRunState(pathname);
    return { states: state ? [state] : [], notRunning: state ? null : { name: path.parse(pathname).name, wasRunning: false } };
  }

  const states = await findStatesByName(argv.mock, argv.workspacePath);
  return { states, notRunning: states.length ? null : { name: argv.mock, wasRunning: false } };
};

const handler = async (argv) => {
  try {
    if (!Number.isFinite(argv.timeout) || argv.timeout <= 0) {
      throw createMockCommandError('Invalid timeout. Use a number of seconds greater than 0.', EXIT_STATUS.ERROR_GENERIC);
    }

    const { states, notRunning } = await getTargets(argv);
    const stopped = await Promise.all(states.map((state) => stopRunState(state, argv.timeout * 1000)));
    const results = notRunning ? [notRunning] : stopped;

    if (argv.json) {
      console.log(JSON.stringify(argv.all ? results : results[0], null, 2));
    } else if (!results.length) {
      console.log(theme.muted('No mock servers are running'));
    } else {
      results.forEach((result) => console.log(describeResult(result)));
    }

    if (results.some((result) => result.failed) || (!argv.all && results[0]?.stopped === false)) {
      process.exit(EXIT_STATUS.ERROR_GENERIC);
    }
  } catch (error) {
    exitWithError(error, { json: argv.json });
  }
};

module.exports = { command, desc, builder, handler };
