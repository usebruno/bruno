const fs = require('fs');
const net = require('net');
const path = require('path');
const { spawn } = require('child_process');
const { CLI_BIN, runCli } = require('../helpers/run-cli');
const { stripAnsi } = require('../helpers/strip-ansi');

const TEST_TIMEOUT = 60000;
const STARTUP_TIMEOUT = 20000;
const CLI_EXIT_TIMEOUT = 20000;
const FIXTURE_DIR = path.join(__dirname, 'fixtures', 'workspace');
const RUNNING_AT_PATTERN = /running at (http:\/\/\S+:(\d+))/;
const STARTUP_DONE_LINE = 'Press Ctrl+C to stop';

const getFreePort = () => new Promise((resolve, reject) => {
  const server = net.createServer();
  server.once('error', reject);
  server.listen(0, '127.0.0.1', () => {
    const { port } = server.address();
    server.close(() => resolve(port));
  });
});

const holdPort = (port) => new Promise((resolve, reject) => {
  const server = net.createServer((socket) => {
    socket.on('error', () => {});
    socket.resume();
  });
  server.once('error', (error) => (error.code === 'EADDRINUSE' ? resolve(null) : reject(error)));
  server.listen(port, '127.0.0.1', () => resolve(server));
});

const releasePort = (server) => new Promise((resolve) => (server ? server.close(resolve) : resolve()));

const waitFor = async (predicate, timeoutMs = STARTUP_TIMEOUT) => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error('Timed out waiting for condition');
};

const homeEnv = (homeDir) => ({ HOME: homeDir, USERPROFILE: homeDir, SNAP_REAL_HOME: homeDir });

const runMockCli = (args, cwd, env = homeEnv(path.join(cwd, '.home'))) => runCli(args, cwd, env, { timeoutMs: CLI_EXIT_TIMEOUT });

const startMock = (args, cwd, env = homeEnv(path.join(cwd, '.home'))) => new Promise((resolve, reject) => {
  const child = spawn(process.execPath, [CLI_BIN, 'mock', 'run', ...args], { cwd, env: { ...process.env, ...env } });
  let output = '';
  const exited = new Promise((resolveExit) => child.on('close', (code) => resolveExit(code)));
  const getOutput = () => stripAnsi(output);
  let timedOut = false;
  const startupTimer = setTimeout(() => {
    timedOut = true;
    child.kill('SIGKILL');
  }, STARTUP_TIMEOUT);

  const onData = (chunk) => {
    output += chunk;
    const match = getOutput().match(RUNNING_AT_PATTERN);
    if (match && getOutput().includes(STARTUP_DONE_LINE)) {
      clearTimeout(startupTimer);
      resolve({ child, exited, getOutput, baseUrl: `http://127.0.0.1:${match[2]}`, port: Number(match[2]) });
    }
  };

  child.stdout.on('data', onData);
  child.stderr.on('data', onData);
  child.on('error', (error) => {
    clearTimeout(startupTimer);
    reject(error);
  });
  exited.then((code) => {
    clearTimeout(startupTimer);
    reject(new Error(timedOut
      ? `bru mock run did not start within ${STARTUP_TIMEOUT} ms and was stopped:\n${getOutput()}`
      : `bru mock run exited with ${code} before starting:\n${getOutput()}`));
  });
});

const setMockFilePort = (workspaceDir, port) => {
  const mockFile = path.join(workspaceDir, 'mocks', 'orders-api.yml');
  fs.writeFileSync(mockFile, fs.readFileSync(mockFile, 'utf8').replace(/port: \d+/, `port: ${port}`));
};

module.exports = {
  FIXTURE_DIR,
  TEST_TIMEOUT,
  getFreePort,
  holdPort,
  homeEnv,
  releasePort,
  runMockCli,
  setMockFilePort,
  startMock,
  waitFor
};
