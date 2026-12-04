const { describe, it, expect, beforeEach, afterEach } = require('@jest/globals');
const fs = require('fs');
const path = require('path');
const { runCli } = require('../helpers/run-cli');
const { stripAnsi } = require('../helpers/strip-ansi');
const { copyFixtureToTmpDir, createTmpDir, removeTmpDir } = require('../helpers/tmp-dir');
const {
  FIXTURE_DIR,
  TEST_TIMEOUT,
  getFreePort,
  holdPort,
  releasePort,
  setMockFilePort,
  startMock,
  waitFor
} = require('./mock-helpers');

describe('bru mock', () => {
  let workspaceDir;
  let runningMock;

  beforeEach(() => {
    workspaceDir = copyFixtureToTmpDir(FIXTURE_DIR, 'mock');
  });

  afterEach(async () => {
    if (runningMock) {
      runningMock.child.kill('SIGKILL');
      await runningMock.exited;
      runningMock = null;
    }
    removeTmpDir(workspaceDir);
  });

  describe('bru mock run', () => {
    it('serves matched, rule-matched and missed requests and logs each one', async () => {
      const port = await getFreePort();
      setMockFilePort(workspaceDir, port);
      runningMock = await startMock(['orders-api'], workspaceDir);

      expect(runningMock.port).toBe(port);
      expect(runningMock.getOutput()).toMatch(/GET\s+│ \/orders\/:id\s+│ Admin order\s+│ 200/);

      const listResponse = await fetch(`${runningMock.baseUrl}/orders`);
      expect(listResponse.status).toBe(200);
      expect(await listResponse.json()).toEqual([{ id: 1 }]);

      const adminResponse = await fetch(`${runningMock.baseUrl}/orders/7`, { headers: { 'x-role': 'admin' } });
      expect(await adminResponse.json()).toEqual({ admin: true });

      expect((await fetch(`${runningMock.baseUrl}/orders/7`)).status).toBe(404);
      expect((await fetch(`${runningMock.baseUrl}/missing`)).status).toBe(404);

      await waitFor(() => runningMock.getOutput().includes('/missing  404'));
      const output = runningMock.getOutput();
      expect(output).toMatch(/GET {2}\/orders {2}200 {2}List orders/);
      expect(output).toMatch(/GET {2}\/orders\/7 {2}200 {2}Admin order/);
      expect(output).toMatch(/GET {2}\/orders\/7 {2}404 {2}no response rules matched/);
      expect(output).toMatch(/GET {2}\/missing {2}404 {2}no route matched/);
    }, TEST_TIMEOUT);

    (process.platform === 'win32' ? it.skip : it)('stops cleanly on SIGTERM, logging requests still in flight', async () => {
      const port = await getFreePort();
      runningMock = await startMock(['orders-api', '--port', String(port), '--delay', '300'], workspaceDir);

      const response = await fetch(`${runningMock.baseUrl}/orders`);
      expect(response.status).toBe(200);

      runningMock.child.kill('SIGTERM');
      expect(await runningMock.exited).toBe(0);
      expect(runningMock.getOutput()).toMatch(/GET {2}\/orders {2}200 {2}List orders/);
      runningMock = null;
    }, TEST_TIMEOUT);

    it('exits 17 when the configured port is busy', async () => {
      const port = await getFreePort();
      setMockFilePort(workspaceDir, port);
      const blocker = await holdPort(port);

      try {
        const result = await runCli(['mock', 'run', 'orders-api'], workspaceDir);
        expect(result.code).toBe(17);
        expect(stripAnsi(result.stderr)).toContain(`Port ${port} is already in use`);
      } finally {
        await releasePort(blocker);
      }
    }, TEST_TIMEOUT);

    it('picks the next free port with --port auto when the configured port is busy', async () => {
      const port = await getFreePort();
      setMockFilePort(workspaceDir, port);
      const blocker = await holdPort(port);

      try {
        runningMock = await startMock(['orders-api', '--port', 'auto'], workspaceDir);
        expect(runningMock.port).toBeGreaterThan(port);
        expect((await fetch(`${runningMock.baseUrl}/orders`)).status).toBe(200);
      } finally {
        await releasePort(blocker);
      }
    }, TEST_TIMEOUT);

    it('falls back from 4000 to the next free port when the mock file has no port', async () => {
      const blocker = await holdPort(4000);

      try {
        runningMock = await startMock(['no-port'], workspaceDir);
        expect(runningMock.port).toBeGreaterThan(4000);
        expect(runningMock.getOutput()).toContain(`Port 4000 is in use, using ${runningMock.port}`);
        expect((await fetch(`${runningMock.baseUrl}/orders`)).status).toBe(200);
      } finally {
        await releasePort(blocker);
      }
    }, TEST_TIMEOUT);

    it('exits 18 for an unknown mock server', async () => {
      const result = await runCli(['mock', 'run', 'unknown'], workspaceDir);
      expect(result.code).toBe(18);
      expect(stripAnsi(result.stderr)).toContain('Mock server "unknown" not found');
    }, TEST_TIMEOUT);

    it('exits 10 for a mock file that does not parse', async () => {
      fs.writeFileSync(path.join(workspaceDir, 'mocks', 'broken.yml'), 'info: [\n  bad');
      const result = await runCli(['mock', 'run', 'broken'], workspaceDir);
      expect(result.code).toBe(10);
      expect(stripAnsi(result.stderr)).toContain('Invalid mock file');
    }, TEST_TIMEOUT);

    it('exits 11 outside a workspace', async () => {
      const outsideDir = createTmpDir('mock-outside');
      try {
        const result = await runCli(['mock', 'run', 'orders-api'], outsideDir);
        expect(result.code).toBe(11);
      } finally {
        removeTmpDir(outsideDir);
      }
    }, TEST_TIMEOUT);
  });

  describe('bru mock list', () => {
    it('prints the mock servers as JSON', async () => {
      const result = await runCli(['mock', 'list', '--json'], workspaceDir);
      expect(result.code).toBe(0);

      const mocks = JSON.parse(result.stdout);
      expect(mocks.map(({ name, port, routeCount, source }) => ({ name, port, routeCount, source }))).toEqual([
        { name: 'no-port', port: null, routeCount: 2, source: { type: 'manual', path: null } },
        { name: 'orders-api', port: 4321, routeCount: 2, source: { type: 'manual', path: null } }
      ]);
    }, TEST_TIMEOUT);

    it('skips an unreadable mock file with a warning', async () => {
      fs.writeFileSync(path.join(workspaceDir, 'mocks', 'broken.yml'), 'info: [\n  bad');
      const result = await runCli(['mock', 'list', '--json'], workspaceDir);
      expect(result.code).toBe(0);
      expect(JSON.parse(result.stdout)).toHaveLength(2);
      expect(stripAnsi(result.stderr)).toContain('Skipped unreadable mock file');
    }, TEST_TIMEOUT);
  });

  describe('bru mock get', () => {
    it('prints a mock server and its routes as JSON, found by file path', async () => {
      const result = await runCli(['mock', 'get', path.join('mocks', 'orders-api.yml'), '--json'], workspaceDir);
      expect(result.code).toBe(0);

      const mock = JSON.parse(result.stdout);
      expect(mock).toMatchObject({ name: 'orders-api', port: 4321, delay: 0 });
      expect(mock.routes.map(({ method, path: routePath }) => `${method} ${routePath}`)).toEqual(['GET /orders', 'GET /orders/:id']);
    }, TEST_TIMEOUT);

    it('prints a JSON error and exits 18 for an unknown mock server', async () => {
      const result = await runCli(['mock', 'get', 'unknown', '--json'], workspaceDir);
      expect(result.code).toBe(18);
      expect(JSON.parse(result.stderr)).toMatchObject({ code: 18 });
    }, TEST_TIMEOUT);
  });
});
