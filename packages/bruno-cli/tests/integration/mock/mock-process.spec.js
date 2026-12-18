const { describe, it, expect, beforeEach, afterEach } = require('@jest/globals');
const fs = require('fs');
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { stripAnsi } = require('../helpers/strip-ansi');
const { copyFixtureToTmpDir, createTmpDir, removeTmpDir } = require('../helpers/tmp-dir');
const { FIXTURE_DIR, TEST_TIMEOUT, getFreePort, holdPort, homeEnv, releasePort, runMockCli, startMock, waitFor } = require('./mock-helpers');

describe('bru mock status and bru mock stop', () => {
  let workspaceDir;
  let homeDir;
  let env;
  let runningMocks;

  const cli = (args, cwd = workspaceDir) => runMockCli(args, cwd, env);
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
  const writeRunRecord = (mockName, fields) => {
    const workspacePath = fs.realpathSync.native(workspaceDir);
    const mockFile = path.join(workspacePath, 'mocks', `${mockName}.yml`);
    const recordName = crypto.createHash('sha256').update(mockFile).digest('hex');
    fs.mkdirSync(runStateDir(), { recursive: true });
    fs.writeFileSync(path.join(runStateDir(), `${recordName}.json`), JSON.stringify({
      mockFile,
      workspaceKey: workspacePath,
      name: mockName,
      host: '127.0.0.1',
      startedAt: new Date().toISOString(),
      runId: 'leftover-run',
      ...fields
    }));
  };
  const spawnUnrelatedProcess = () => {
    const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)']);
    const exited = new Promise((resolve) => child.on('close', resolve));
    return { child, exited };
  };
  const listenWithHttp = (port) => new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => res.end('other program'));
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve(server));
  });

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
    expect(stripAnsi(secondRun.stderr)).toContain('Mock server "orders-api" is already running (bru mock run, pid ');

    const samePort = await cli(['mock', 'run', 'no-port', '--port', String(port)]);
    expect(samePort.code).toBe(17);
    expect(stripAnsi(samePort.stderr)).toContain(`Port ${port} is already used by mock server "orders-api" (bru mock run, pid `);
  }, TEST_TIMEOUT);

  (process.platform === 'win32' ? it.skip : it)('says the mock is already running when it is started again through a symlink to its workspace', async () => {
    const port = await getFreePort();
    await start(['orders-api', '--port', String(port)]);
    const linkDir = createTmpDir('mock-workspace-link');
    const workspaceLink = path.join(linkDir, 'workspace');
    fs.symlinkSync(workspaceDir, workspaceLink);

    try {
      const secondRun = await cli(['mock', 'run', 'orders-api', '--port', String(port), '--workspace-path', workspaceLink], linkDir);
      expect(secondRun.code).toBe(17);
      expect(stripAnsi(secondRun.stderr)).toContain('Mock server "orders-api" is already running (bru mock run, pid ');
    } finally {
      removeTmpDir(linkDir);
    }
  }, TEST_TIMEOUT);

  (process.platform === 'win32' ? it.skip : it)('keeps run records readable by their owner only', async () => {
    await start(['orders-api', '--port', String(await getFreePort())]);

    const [recordName] = fs.readdirSync(runStateDir());
    expect(fs.statSync(runStateDir()).mode & 0o777).toBe(0o700);
    expect(fs.statSync(path.join(runStateDir(), recordName)).mode & 0o777).toBe(0o600);
  }, TEST_TIMEOUT);

  it('stops a mock by name from outside the workspace', async () => {
    const port = await getFreePort();
    const mock = await start(['orders-api', '--port', String(port)]);
    const outsideDir = createTmpDir('mock-stop-outside');

    try {
      const stopped = await cliJson(['mock', 'stop', 'orders-api'], outsideDir);
      expect(stopped.body).toEqual({ name: 'orders-api', wasRunning: true, stopped: true, forced: false, pid: mock.child.pid, port });
      await mock.exited;

      expect((await cliJson(['mock', 'stop', 'orders-api'], outsideDir)).body).toEqual({ name: 'orders-api', wasRunning: false });
    } finally {
      removeTmpDir(outsideDir);
    }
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
    const appProcess = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)']);
    const appExited = new Promise((resolve) => appProcess.on('close', resolve));
    writeRunRecord('no-port', { pid: appProcess.pid, port: appPort, startedBy: 'app' });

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
      expect(appProcess.exitCode).toBeNull();
    } finally {
      appProcess.kill('SIGKILL');
      await appExited;
      await releasePort(appListener);
    }
  }, TEST_TIMEOUT);

  it('stops only the current workspace\'s mocks with --all, or the given one with --workspace-path', async () => {
    const otherWorkspaceDir = copyFixtureToTmpDir(FIXTURE_DIR, 'mock-process-other');
    let other = null;

    try {
      const mine = await start(['orders-api', '--port', String(await getFreePort())]);
      other = await startMock(['orders-api', '--port', String(await getFreePort())], otherWorkspaceDir, env);

      const invalid = await cli(['mock', 'stop', '--all', '--workspace-path', path.join(workspaceDir, 'missing')]);
      expect(invalid.code).toBe(11);
      expect((await fetch(`${mine.baseUrl}/orders`)).status).toBe(200);
      expect((await fetch(`${other.baseUrl}/orders`)).status).toBe(200);

      const stopped = await cliJson(['mock', 'stop', '--all']);
      expect(stopped.code).toBe(0);
      expect(stopped.body).toEqual([expect.objectContaining({ pid: mine.child.pid, stopped: true })]);
      await mine.exited;
      expect((await fetch(`${other.baseUrl}/orders`)).status).toBe(200);

      const noneHere = await cli(['mock', 'stop', '--all']);
      expect(noneHere.code).toBe(0);
      expect(stripAnsi(noneHere.stdout)).toContain('No mock servers are running in this workspace (1 running in other workspaces');
      expect((await cliJson(['mock', 'stop', '--all'])).body).toEqual([]);

      const stoppedOther = await cliJson(['mock', 'stop', '--all', '--workspace-path', otherWorkspaceDir]);
      expect(stoppedOther.code).toBe(0);
      expect(stoppedOther.body).toEqual([expect.objectContaining({ pid: other.child.pid, stopped: true })]);
      await other.exited;
      other = null;
    } finally {
      if (other) {
        other.child.kill('SIGKILL');
        await other.exited;
      }
      removeTmpDir(otherWorkspaceDir);
    }
  }, TEST_TIMEOUT);

  it('shortens mock file paths inside the home folder only, not in a sibling folder with a longer name', async () => {
    const baseDir = fs.realpathSync(createTmpDir('mock-home-boundary'));
    const homeOnlyEnv = homeEnv(path.join(baseDir, 'bob'));
    const insideHome = path.join(baseDir, 'bob', 'workspace');
    const siblingOfHome = path.join(baseDir, 'bobby', 'workspace');
    const started = [];

    try {
      for (const dir of [insideHome, siblingOfHome]) {
        fs.cpSync(FIXTURE_DIR, dir, { recursive: true });
        started.push(await startMock(['orders-api', '--port', String(await getFreePort())], dir, homeOnlyEnv));
      }

      const status = await runMockCli(['mock', 'status'], baseDir, homeOnlyEnv);
      const output = stripAnsi(status.stdout);
      expect(output).toContain(path.join('~', 'workspace', 'mocks', 'orders-api.yml'));
      expect(output).toContain(path.join(siblingOfHome, 'mocks', 'orders-api.yml'));
      expect(output).not.toContain(`~by${path.sep}`);
    } finally {
      for (const mock of started) {
        mock.child.kill('SIGKILL');
        await mock.exited;
      }
      removeTmpDir(baseDir);
    }
  }, TEST_TIMEOUT);

  (process.platform === 'win32' ? it.skip : it)('forces a mock that ignores the stop signal after the timeout', async () => {
    const port = await getFreePort();
    const stubborn = spawn(process.execPath, ['-e', `
      process.on('SIGTERM', () => {});
      require('http')
        .createServer((req, res) => res.writeHead(204, { 'x-bruno-mock-run-id': 'stubborn-run' }).end())
        .listen(${port}, '127.0.0.1', () => console.log('listening'));
    `], { stdio: ['ignore', 'pipe', 'ignore'] });
    const exited = new Promise((resolve) => stubborn.on('close', resolve));
    let output = '';
    stubborn.stdout.on('data', (chunk) => { output += chunk; });

    try {
      await waitFor(() => output.includes('listening'));
      writeRunRecord('orders-api', { pid: stubborn.pid, port, startedBy: 'cli', runId: 'stubborn-run' });

      const stopped = await cliJson(['mock', 'stop', 'orders-api', '--timeout', '1']);
      expect(stopped.code).toBe(0);
      expect(stopped.body).toEqual({ name: 'orders-api', wasRunning: true, stopped: true, forced: true, pid: stubborn.pid, port });
      await exited;
      expect(fs.readdirSync(runStateDir())).toHaveLength(0);
    } finally {
      stubborn.kill('SIGKILL');
      await exited;
    }
  }, TEST_TIMEOUT);

  it('starts a mock whose leftover record names a process id now used by another program', async () => {
    const port = await getFreePort();
    const unrelated = spawnUnrelatedProcess();
    writeRunRecord('orders-api', { pid: unrelated.child.pid, port, startedBy: 'cli' });

    try {
      const mock = await start(['orders-api', '--port', String(port)]);
      expect((await cliJson(['mock', 'status'])).body).toEqual([expect.objectContaining({ name: 'orders-api', pid: mock.child.pid, port })]);
      expect(unrelated.child.exitCode).toBeNull();
    } finally {
      unrelated.child.kill('SIGKILL');
      await unrelated.exited;
    }
  }, TEST_TIMEOUT);

  it('does not signal the process a leftover record names when another program answers on its port', async () => {
    const port = await getFreePort();
    const otherProgram = await listenWithHttp(port);
    const unrelated = spawnUnrelatedProcess();
    writeRunRecord('orders-api', { pid: unrelated.child.pid, port, startedBy: 'cli' });

    try {
      expect((await cliJson(['mock', 'stop', 'orders-api'])).body).toEqual({ name: 'orders-api', wasRunning: false });
      expect((await cliJson(['mock', 'stop', '--all'])).body).toEqual([]);
      expect((await cliJson(['mock', 'status'])).body).toEqual([]);
      expect(fs.readdirSync(runStateDir())).toHaveLength(0);
      expect(unrelated.child.exitCode).toBeNull();
    } finally {
      unrelated.child.kill('SIGKILL');
      await unrelated.exited;
      await releasePort(otherProgram);
    }
  }, TEST_TIMEOUT);

  it('refuses to stop a recorded process that does not confirm it is the mock server', async () => {
    const port = await getFreePort();
    const silentListener = await holdPort(port);
    const unrelated = spawnUnrelatedProcess();
    writeRunRecord('orders-api', { pid: unrelated.child.pid, port, startedBy: 'cli' });

    try {
      const stopped = await cliJson(['mock', 'stop', 'orders-api', '--timeout', '1']);
      expect(stopped.code).toBe(255);
      expect(stopped.body).toEqual(expect.objectContaining({ name: 'orders-api', stopped: false, failed: true, pid: unrelated.child.pid }));
      expect(stopped.body.reason).toContain('could not be confirmed as this mock server');
      expect(unrelated.child.exitCode).toBeNull();
    } finally {
      unrelated.child.kill('SIGKILL');
      await unrelated.exited;
      await releasePort(silentListener);
    }
  }, TEST_TIMEOUT);

  it.each(['0', '-1', 'abc'])('rejects stop --timeout %s', async (timeout) => {
    const result = await cli(['mock', 'stop', 'orders-api', '--timeout', timeout]);
    expect(result.code).toBe(255);
    expect(stripAnsi(result.stderr)).toContain('Invalid timeout. Use a number of seconds greater than 0.');
  }, TEST_TIMEOUT);

  it.each([
    ['host', 5],
    ['name', 5],
    ['mockFile', null],
    ['startedBy', 1]
  ])('skips a record whose %s is %p instead of failing every command', async (field, value) => {
    const port = await getFreePort();
    const listener = await holdPort(port);
    const recorded = spawnUnrelatedProcess();
    writeRunRecord('orders-api', { pid: recorded.child.pid, port, startedBy: 'cli', [field]: value });

    try {
      const status = await cliJson(['mock', 'status']);
      expect(status.code).toBe(0);
      expect(status.body).toEqual([]);
      expect((await cliJson(['mock', 'stop', '--all'])).code).toBe(0);
      expect(fs.readdirSync(runStateDir())).toHaveLength(0);
      expect(recorded.child.exitCode).toBeNull();
    } finally {
      recorded.child.kill('SIGKILL');
      await recorded.exited;
      await releasePort(listener);
    }
  }, TEST_TIMEOUT);

  it('runs only one of two starts of the same mock made at the same moment', async () => {
    const results = await Promise.allSettled([
      start(['orders-api', '--port', String(await getFreePort())]),
      start(['orders-api', '--port', String(await getFreePort())])
    ]);

    const started = results.filter((result) => result.status === 'fulfilled').map((result) => result.value);
    const refused = results.filter((result) => result.status === 'rejected').map((result) => result.reason.message);
    expect(started).toHaveLength(1);
    expect(refused).toEqual([expect.stringContaining('exited with 17')]);
    expect(refused[0]).toContain('Mock server "orders-api" is already running');

    const status = await cliJson(['mock', 'status']);
    expect(status.body).toEqual([expect.objectContaining({ name: 'orders-api', pid: started[0].child.pid })]);
  }, TEST_TIMEOUT);

  it.each([undefined, null, 70000, 'abc', 3.5])('discards a record whose port is %p', async (port) => {
    writeRunRecord('orders-api', { pid: process.pid, port, startedBy: 'cli' });

    const status = await cliJson(['mock', 'status']);
    expect(status.code).toBe(0);
    expect(status.body).toEqual([]);
    expect(fs.readdirSync(runStateDir())).toHaveLength(0);
  }, TEST_TIMEOUT);

  it('rejects stop with neither a mock nor --all', async () => {
    const result = await cli(['mock', 'stop']);
    expect(result.code).toBe(255);
    expect(stripAnsi(result.stderr)).toContain('Name a mock server to stop, or pass --all.');
  }, TEST_TIMEOUT);
});
