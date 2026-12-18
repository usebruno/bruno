const fs = require('fs');
const path = require('path');
const { setTimeout: sleep } = require('node:timers/promises');
const {
  RUN_IDENTITY,
  confirmRunIdentity,
  getRunState,
  isProcessAlive,
  listRunStates,
  removeRunState,
  toCanonicalPath
} = require('@usebruno/mock-server');
const { EXIT_STATUS } = require('../../constants');
const chalk = require('chalk');
const {
  createMockCommandError,
  exitWithError,
  filterByMockName,
  isMockFilePathReference,
  resolveWorkspacePath,
  stripControlCharacters
} = require('../../utils/mock');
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
      description: 'Stop every mock server started with bru mock run in this workspace, or every one when run outside a workspace'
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
    .example('$0 mock stop --all', 'Stop every mock server started with bru mock run in this workspace');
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
    const identity = await confirmRunIdentity(state);
    if (identity === RUN_IDENTITY.REFUTED) {
      removeRunState(state.mockFile, state.pid);
      return { name: state.name, wasRunning: false };
    }
    if (identity !== RUN_IDENTITY.CONFIRMED) {
      return {
        ...result,
        stopped: false,
        failed: true,
        reason: `not answering on port ${state.port}, so pid ${state.pid} could not be confirmed as this mock server and was left running`
      };
    }

    sendSignal(state.pid, 'SIGTERM');
    let forced = false;
    if (!(await waitForExit(state.pid, timeoutMs))) {
      forced = true;
      sendSignal(state.pid, 'SIGKILL');
      if (!(await waitForExit(state.pid, FORCED_EXIT_TIMEOUT_MS))) {
        return { ...result, stopped: false, failed: true, reason: 'still running; it did not exit after being forced to stop' };
      }
    }

    removeRunState(state.mockFile, state.pid);
    return { ...result, stopped: true, forced };
  } catch (error) {
    return { ...result, stopped: false, failed: true, reason: `still running; stopping it failed: ${error.message}` };
  }
};

const describeResult = (result) => {
  const name = stripControlCharacters(result.name);
  if (!result.wasRunning && result.runningElsewhere) {
    return chalk.dim(`Mock server "${name}" is not running in this workspace (${result.runningElsewhere} running in other workspaces; stop it by its file path or --workspace-path)`);
  }
  if (!result.wasRunning) {
    return chalk.dim(`Mock server "${name}" is not running`);
  }
  if (!result.stopped) {
    return chalk.yellow(`Mock server "${name}" is ${result.reason}`);
  }
  const how = result.forced ? ' (forced after the timeout)' : '';
  return chalk.green(`Stopped mock server "${name}" (pid ${result.pid}, port ${result.port})${how}`);
};

const describeNoneRunning = (runningElsewhere) => (
  runningElsewhere
    ? `No mock servers are running in this workspace (${runningElsewhere} running in other workspaces; use --workspace-path, or run it outside a workspace)`
    : 'No mock servers are running'
);

const getWorkspaceKey = (workspacePathOption) => {
  const workspacePath = workspacePathOption ? resolveWorkspacePath(workspacePathOption) : findWorkspacePath(process.cwd());
  return workspacePath ? toCanonicalPath(workspacePath) : null;
};

const matchStatesByName = (states, name) => filterByMockName(states, name, {
  getName: (state) => state.name,
  getPathname: (state) => state.mockFile
});

const findStatesByName = async (name, workspaceKey) => {
  const states = await listRunStates();
  const matches = matchStatesByName(states.filter((state) => !workspaceKey || state.workspaceKey === workspaceKey), name);

  if (matches.length > 1) {
    throw createMockCommandError(
      `More than one running mock server is named "${name}" (${matches.map((state) => state.mockFile).join(', ')}). Stop it by its file path.`,
      EXIT_STATUS.ERROR_GENERIC
    );
  }

  const runningElsewhere = matches.length || !workspaceKey ? 0 : matchStatesByName(states, name).length;
  return { matches, runningElsewhere };
};

const findStateByPath = async (reference, workspacePathOption) => {
  const pathname = path.resolve(reference);
  const state = await getRunState(pathname);
  if (state && workspacePathOption && state.workspaceKey !== getWorkspaceKey(workspacePathOption)) {
    throw createMockCommandError(
      `Mock file ${pathname} is not in the workspace ${path.resolve(workspacePathOption)}`,
      EXIT_STATUS.ERROR_GENERIC
    );
  }
  return state;
};

const getTargets = async (argv) => {
  if (argv.all && argv.mock) {
    throw createMockCommandError('Name a mock server or pass --all, not both.', EXIT_STATUS.ERROR_GENERIC);
  }
  if (argv.all) {
    const workspaceKey = getWorkspaceKey(argv.workspacePath);
    const states = await listRunStates();
    const inWorkspace = states.filter((state) => !workspaceKey || state.workspaceKey === workspaceKey);
    return { states: inWorkspace, runningElsewhere: states.length - inWorkspace.length };
  }
  if (!argv.mock) {
    throw createMockCommandError('Name a mock server to stop, or pass --all.', EXIT_STATUS.ERROR_GENERIC);
  }

  if (isMockFilePathReference(argv.mock)) {
    const state = await findStateByPath(argv.mock, argv.workspacePath);
    if (state || fs.existsSync(path.resolve(argv.mock))) {
      return { states: state ? [state] : [], notRunning: state ? null : { name: path.parse(argv.mock).name, wasRunning: false } };
    }
  }

  const { matches, runningElsewhere } = await findStatesByName(argv.mock, getWorkspaceKey(argv.workspacePath));
  return {
    states: matches,
    notRunning: matches.length ? null : { name: argv.mock, wasRunning: false, ...(runningElsewhere && { runningElsewhere }) }
  };
};

const handler = async (argv) => {
  try {
    if (!Number.isFinite(argv.timeout) || argv.timeout <= 0) {
      throw createMockCommandError('Invalid timeout. Use a number of seconds greater than 0.', EXIT_STATUS.ERROR_GENERIC);
    }

    const { states, notRunning, runningElsewhere } = await getTargets(argv);
    const stopped = await Promise.all(states.map((state) => stopRunState(state, argv.timeout * 1000)));
    const results = notRunning ? [notRunning] : stopped;

    if (argv.json) {
      console.log(JSON.stringify(argv.all ? results : results[0], null, 2));
    } else if (!results.length) {
      console.log(chalk.dim(describeNoneRunning(runningElsewhere)));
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
