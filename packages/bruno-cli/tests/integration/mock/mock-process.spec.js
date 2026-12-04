const { describe, it, expect, beforeEach, afterEach } = require('@jest/globals');
const fs = require('fs');
const path = require('path');
const { generateUidBasedOnHash } = require('@usebruno/common').utils;
const { runCli } = require('../helpers/run-cli');
const { stripAnsi } = require('../helpers/strip-ansi');
const { copyFixtureToTmpDir, removeTmpDir } = require('../helpers/tmp-dir');
const { FIXTURE_DIR, TEST_TIMEOUT, getFreePort, holdPort, homeEnv, releasePort, startMock } = require('./mock-helpers');

describe('bru mock status, bru mock stop and bru run --mock', () => {
  let workspaceDir;
  let homeDir;
  let env;
  let runningMocks;

  const cli = (args, cwd = workspaceDir) => runCli(args, cwd, env);
  const cliJson = async (args, cwd = workspaceDir) => {
    const result = await cli([...args, '--json'], cwd);
    return { code: result.code, body: JSON.parse(result.stdout), stderr: result.stderr };
  };
  const start = async (args) => {
    const mock = await startMock(args, workspaceDir, env);
    runningMocks.push(mock);
    return mock;
  };
  const runStateDir = () => path.join(homeDir, '.bruno', 'mock-servers');

  beforeEach(() => {
    workspaceDir = copyFixtureToTmpDir(FIXTURE_DIR, 'mock-process');
    homeDir = path.join(workspaceDir, '.home');
    env = homeEnv(homeDir);
    runningMocks = [];
  });

  afterEach(async () => {
    for (const mock of runningMocks) {
      mock.child.kill('SIGKILL');
      await mock.exited;
    }
    removeTmpDir(workspaceDir);
  });

  it('lists a running mock, stops it, and reports it as stopped', async () => {
    const port = await getFreePort();
    const mock = await start(['orders-api', '--port', String(port)]);

    const status = await cliJson(['mock', 'status']);
    expect(status.body).toEqual([expect.objectContaining({
      name: 'orders-api',
      port,
      url: `http://127.0.0.1:${port}`,
      pid: mock.child.pid,
      startedBy: 'cli'
    })]);

    const stopped = await cliJson(['mock', 'stop', 'orders-api']);
    expect(stopped.body).toEqual({ name: 'orders-api', wasRunning: true, stopped: true, forced: false, pid: mock.child.pid, port });
    const exitCode = await mock.exited;
    if (process.platform !== 'win32') {
      expect(exitCode).toBe(0);
    }

    expect((await cliJson(['mock', 'status'])).body).toEqual([]);
    expect((await cliJson(['mock', 'stop', 'orders-api'])).body).toEqual({ name: 'orders-api', wasRunning: false });
  }, TEST_TIMEOUT);

  it('refuses a second run of the same mock and names the mock holding a port', async () => {
    const port = await getFreePort();
    await start(['orders-api', '--port', String(port)]);

    const secondRun = await cli(['mock', 'run', 'orders-api', '--port', String(await getFreePort())]);
    expect(secondRun.code).toBe(17);
    expect(stripAnsi(secondRun.stderr)).toContain('Mock server "orders-api" is already running from bru mock run');

    const samePort = await cli(['mock', 'run', 'no-port', '--port', String(port)]);
    expect(samePort.code).toBe(17);
    expect(stripAnsi(samePort.stderr)).toContain(`Port ${port} is already used by mock server "orders-api"`);
  }, TEST_TIMEOUT);

  it('removes the record of a mock whose process died', async () => {
    const mock = await start(['orders-api', '--port', String(await getFreePort())]);
    expect(fs.readdirSync(runStateDir())).toHaveLength(1);

    mock.child.kill('SIGKILL');
    await mock.exited;

    expect((await cliJson(['mock', 'status'])).body).toEqual([]);
    expect(fs.readdirSync(runStateDir())).toHaveLength(0);
  }, TEST_TIMEOUT);

  it('does not stop a mock running in the Bruno app, including with --all', async () => {
    const appPort = await getFreePort();
    const appListener = await holdPort(appPort);
    const mockFile = path.join(fs.realpathSync(workspaceDir), 'mocks', 'no-port.yml');
    fs.mkdirSync(runStateDir(), { recursive: true });
    fs.writeFileSync(path.join(runStateDir(), `${generateUidBasedOnHash(mockFile)}.json`), JSON.stringify({
      mockFile,
      name: 'no-port',
      pid: process.pid,
      port: appPort,
      host: '127.0.0.1',
      startedBy: 'app',
      startedAt: new Date().toISOString()
    }));

    try {
      const single = await cli(['mock', 'stop', 'no-port']);
      expect(single.code).toBe(255);
      expect(stripAnsi(single.stdout)).toContain('is running in the Bruno app; stop it there');

      const cliMock = await start(['orders-api', '--port', String(await getFreePort())]);
      const all = await cliJson(['mock', 'stop', '--all']);
      expect(all.code).toBe(0);
      expect(all.body).toEqual(expect.arrayContaining([
        expect.objectContaining({ name: 'no-port', stopped: false }),
        expect.objectContaining({ name: 'orders-api', stopped: true })
      ]));
      await cliMock.exited;

      expect((await cliJson(['mock', 'status'])).body).toEqual([expect.objectContaining({ name: 'no-port', startedBy: 'app' })]);
    } finally {
      await releasePort(appListener);
    }
  }, TEST_TIMEOUT);

  it('rejects stop with neither a mock nor --all', async () => {
    const result = await cli(['mock', 'stop']);
    expect(result.code).toBe(255);
  }, TEST_TIMEOUT);

  describe('bru run --mock', () => {
    const collectionDir = () => path.join(workspaceDir, 'collections', 'api');

    it('sends requests for the mapped origin to the mock and exits when done', async () => {
      const result = await cli(['run', '--mock', 'https://api.example.com=orders-api'], collectionDir());
      const output = stripAnsi(result.stdout);

      expect(result.code).toBe(0);
      expect(output).toContain('Mocking https://api.example.com with "orders-api"');
      expect(output).toContain('1 (1 Passed)');
    }, TEST_TIMEOUT);

    it('rejects a mapping without an origin', async () => {
      const result = await cli(['run', '--mock', 'api.example.com=orders-api'], collectionDir());
      expect(result.code).toBe(255);
      expect(stripAnsi(result.stderr)).toContain('Invalid --mock');
    }, TEST_TIMEOUT);

    it('exits 18 for an unknown mock', async () => {
      const result = await cli(['run', '--mock', 'https://api.example.com=unknown'], collectionDir());
      expect(result.code).toBe(18);
    }, TEST_TIMEOUT);
  });
});
