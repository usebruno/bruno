const { describe, it, expect, beforeEach, afterEach } = require('@jest/globals');
const { spawn } = require('child_process');
const { CLI_BIN } = require('../helpers/run-cli');
const { copyFixtureToTmpDir, removeTmpDir } = require('../helpers/tmp-dir');
const {
  FIXTURE_DIR,
  TEST_TIMEOUT,
  getFreePort,
  holdPort,
  releasePort,
  runMockCli,
  startMock
} = require('./mock-helpers');

const EXIT_PORT_IN_USE = 17;
const SIGTERM_EXIT_CODE = 143;

describe('bru mock run process', () => {
  let workspaceDir;
  let runningMock;
  let heldPort;

  beforeEach(() => {
    workspaceDir = copyFixtureToTmpDir(FIXTURE_DIR, 'mock-process');
  });

  afterEach(async () => {
    if (runningMock) {
      runningMock.child.kill('SIGKILL');
      await runningMock.exited;
      runningMock = null;
    }
    await releasePort(heldPort);
    heldPort = null;
    removeTmpDir(workspaceDir);
  });

  describe('naming whoever holds the port', () => {
    it('names the mock server holding the port, even in another process', async () => {
      const port = await getFreePort();
      runningMock = await startMock(['orders-api', '--port', String(port)], workspaceDir);

      const result = await runMockCli(['mock', 'run', 'no-port', '--port', String(port)], workspaceDir);

      expect(result.code).toBe(EXIT_PORT_IN_USE);
      expect(result.stderr).toContain('is already used by mock server "orders-api"');
    }, TEST_TIMEOUT);

    it('reports a port held by anything else as another program', async () => {
      const port = await getFreePort();
      heldPort = await holdPort(port);

      const result = await runMockCli(['mock', 'run', 'orders-api', '--port', String(port)], workspaceDir);

      expect(result.code).toBe(EXIT_PORT_IN_USE);
      expect(result.stderr).toContain('is already in use by another program');
    }, TEST_TIMEOUT);

    it('names itself in the Server header of every response, including a miss', async () => {
      runningMock = await startMock(['orders-api', '--port', String(await getFreePort())], workspaceDir);

      const matched = await fetch(`${runningMock.baseUrl}/orders`);
      const missed = await fetch(`${runningMock.baseUrl}/no-such-route`);

      expect(matched.headers.get('server')).toBe('BrunoMock/orders-api');
      expect(missed.status).toBe(404);
      expect(missed.headers.get('server')).toBe('BrunoMock/orders-api');
    }, TEST_TIMEOUT);
  });

  // The risky window is startup, where module loading blocks the event loop.
  (process.platform === 'win32' ? describe.skip : describe)('shutting down on a signal', () => {
    const runUntilSignalled = (port, delayMs) => new Promise((resolve) => {
      const child = spawn(process.execPath, [CLI_BIN, 'mock', 'run', 'orders-api', '--port', String(port)], {
        cwd: workspaceDir,
        env: { ...process.env }
      });
      let output = '';
      child.stdout.on('data', (chunk) => { output += chunk; });
      child.stderr.on('data', (chunk) => { output += chunk; });
      setTimeout(() => child.kill('SIGTERM'), delayMs);
      child.on('close', (code, signal) => resolve({ code, signal, output }));
    });

    it.each([0, 50, 400, 800, 1200])('exits without hanging when SIGTERM arrives after %i ms', async (delayMs) => {
      const port = await getFreePort();

      const { code, signal } = await runUntilSignalled(port, delayMs);

      // Any ending will do; hanging until the grace period runs out is the failure being guarded.
      expect(code === 0 || code === SIGTERM_EXIT_CODE || signal === 'SIGTERM').toBe(true);
      heldPort = await holdPort(port);
      expect(heldPort).not.toBeNull();
    }, TEST_TIMEOUT);

    it('closes the server and says so when stopped after it is serving', async () => {
      const port = await getFreePort();

      const { child, exited, getOutput } = await startMock(['orders-api', '--port', String(port)], workspaceDir);

      child.kill('SIGTERM');

      expect(await exited).toBe(0);
      expect(getOutput()).toContain('Stopping mock server');
      heldPort = await holdPort(port);
      expect(heldPort).not.toBeNull();
    }, TEST_TIMEOUT);
  });
});
