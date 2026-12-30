const { describe, it, expect, beforeEach, afterEach } = require('@jest/globals');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { CLI_BIN } = require('../helpers/run-cli');
const { stripAnsi } = require('../helpers/strip-ansi');
const { copyFixtureToTmpDir, removeTmpDir } = require('../helpers/tmp-dir');
const { FIXTURE_DIR, TEST_TIMEOUT, getFreePort, homeEnv, runMockCli, startMock, waitFor } = require('./mock-helpers');

const STALLED_SHUTDOWN_LIMIT_MS = 8000;

describe('bru mock run --watch, --verbose and --delay', () => {
  let workspaceDir;
  let runningMock;

  beforeEach(() => {
    workspaceDir = copyFixtureToTmpDir(FIXTURE_DIR, 'mock-run-options');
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
    it('keeps serving without reloading when the file watcher cannot start', async () => {
      const failingWatchStub = path.join(workspaceDir, 'failing-watch.js');
      fs.writeFileSync(failingWatchStub, `require('fs').watch = () => {
        throw Object.assign(new Error('ENOSPC: System limit for number of file watchers reached'), { code: 'ENOSPC' });
      };`);
      const env = {
        ...homeEnv(path.join(workspaceDir, '.home')),
        NODE_OPTIONS: `--require "${failingWatchStub.split(path.sep).join('/')}"`
      };

      runningMock = await startMock(['orders-api', '--port', String(await getFreePort()), '--watch'], workspaceDir, env);

      const output = runningMock.getOutput();
      expect(output).toContain('Could not watch orders-api.yml (ENOSPC: System limit for number of file watchers reached); the mock server keeps running without reloading.');
      expect(output).not.toContain('Watching orders-api.yml');
      expect((await fetch(`${runningMock.baseUrl}/orders`)).status).toBe(200);
    }, TEST_TIMEOUT);

    it('reloads the routes when the mock file changes with --watch', async () => {
      const port = await getFreePort();
      runningMock = await startMock(['orders-api', '--port', String(port), '-w'], workspaceDir);
      expect(await (await fetch(`${runningMock.baseUrl}/orders`)).json()).toEqual([{ id: 1 }]);

      const mockFile = path.join(workspaceDir, 'mocks', 'orders-api.yml');
      fs.writeFileSync(mockFile, fs.readFileSync(mockFile, 'utf8').replace('\'[{"id":1}]\'', '\'[{"id":2}]\''));

      await waitFor(() => runningMock.getOutput().includes('Reloaded orders-api.yml'));
      expect(await (await fetch(`${runningMock.baseUrl}/orders`)).json()).toEqual([{ id: 2 }]);
    }, TEST_TIMEOUT);

    it('logs request details with sensitive values redacted with --verbose', async () => {
      const port = await getFreePort();
      runningMock = await startMock(['orders-api', '--port', String(port), '--verbose'], workspaceDir);

      await fetch(`${runningMock.baseUrl}/orders?page=2&api_key=secret-key`, {
        method: 'POST',
        headers: { 'Authorization': 'Bearer secret-token', 'Content-Type': 'application/json', 'X-Trace': 't1', 'Referer': 'https://app.test/cb?state=ok&access_token=secret-ref' },
        body: JSON.stringify({ status: 'draft', card: { token: 'secret-card' } })
      });
      await fetch(`${runningMock.baseUrl}/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain' },
        body: JSON.stringify({ note: 'ok', refresh_token: 'secret-text' })
      });

      await waitFor(() => runningMock.getOutput().includes('"note":"ok"'));
      const output = runningMock.getOutput();
      expect(output).toContain('authorization: <redacted>');
      expect(output).toContain('x-trace: t1');
      expect(output).toContain('referer: https://app.test/cb?state=ok&access_token=<redacted>');
      expect(output).toContain('page: 2');
      expect(output).toContain('api_key: <redacted>');
      expect(output).toContain('{"status":"draft","card":{"token":"<redacted>"}}');
      expect(output).toContain('{"note":"ok","refresh_token":"<redacted>"}');
      expect(output).not.toContain('secret-');
    }, TEST_TIMEOUT);

    it('explains which response rules passed or failed without --verbose, and leaves out request details', async () => {
      const port = await getFreePort();
      runningMock = await startMock(['orders-api', '--port', String(port)], workspaceDir);

      await fetch(`${runningMock.baseUrl}/orders/7`, { headers: { 'x-role': 'viewer' } });
      await waitFor(() => runningMock.getOutput().includes('got "viewer"'));
      await fetch(`${runningMock.baseUrl}/orders/8`, { headers: { 'x-role': 'admin' } });
      await waitFor(() => runningMock.getOutput().includes('got "admin"'));

      const output = runningMock.getOutput();
      expect(output).toContain('✗  Admin order   header x-role   equals "admin"   got "viewer"');
      expect(output).toContain('✓  Admin order   header x-role   equals "admin"   got "admin"');
      expect(output).not.toContain('x-role: viewer');
    }, TEST_TIMEOUT);

    it('lines up every condition of a response and redacts sensitive values the request sent', async () => {
      const mockFile = path.join(workspaceDir, 'mocks', 'orders-api.yml');
      fs.writeFileSync(mockFile, fs.readFileSync(mockFile, 'utf8').replace(
        'operation: all\n      conditions:\n',
        'operation: any\n      conditions:\n        - source: header\n          key: authorization\n          operator: equals\n          value: admin-token\n'
      ));
      const port = await getFreePort();
      runningMock = await startMock(['orders-api', '--port', String(port)], workspaceDir);

      await fetch(`${runningMock.baseUrl}/orders/7`, { headers: { 'authorization': 'Bearer secret-token', 'x-role': 'viewer' } });
      await waitFor(() => runningMock.getOutput().includes('got "viewer"'));

      const lines = runningMock.getOutput().split('\n');
      const first = lines.find((line) => line.includes('header authorization'));
      const second = lines.find((line) => line.includes('header x-role'));
      expect(first).toMatch(/✗ +Admin order +header authorization +equals "admin-token" +got <redacted>/);
      expect(second).toMatch(/^ +or +header x-role +equals "admin" +got "viewer"$/);
      expect(second.indexOf('header')).toBe(first.indexOf('header'));
      expect(second.indexOf('got')).toBe(first.indexOf('got'));
      expect(runningMock.getOutput()).not.toContain('secret-token');
    }, TEST_TIMEOUT);

    it('logs only the size of a request body above 64 KB with --verbose', async () => {
      const port = await getFreePort();
      runningMock = await startMock(['orders-api', '--port', String(port), '--verbose'], workspaceDir);

      const body = JSON.stringify({ token: 'secret-large', padding: 'x'.repeat(70000) });
      await fetch(`${runningMock.baseUrl}/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body
      });

      const sizeLine = `(${Buffer.byteLength(body)} bytes, not shown)`;
      await waitFor(() => runningMock.getOutput().includes(sizeLine));
      const output = runningMock.getOutput();
      expect(output).toContain(sizeLine);
      expect(output).not.toContain('secret-');
      expect(output).not.toContain('xxxxxxxx');
    }, TEST_TIMEOUT);
  });

  describe('shutdown', () => {
    (process.platform === 'darwin' ? it : it.skip)('exits on SIGTERM even when nothing reads its output', async () => {
      const port = await getFreePort();
      const child = spawn(process.execPath, [CLI_BIN, 'mock', 'run', 'orders-api', '--port', String(port), '--verbose'], {
        cwd: workspaceDir,
        env: { ...process.env, ...homeEnv(path.join(workspaceDir, '.home')) },
        stdio: ['ignore', 'pipe', 'ignore']
      });
      const exited = new Promise((resolve) => child.on('close', resolve));

      try {
        const isUp = () => fetch(`http://127.0.0.1:${port}/orders`).then(() => true, () => false);
        const deadline = Date.now() + 20000;
        while (!(await isUp())) {
          if (Date.now() >= deadline) {
            throw new Error('bru mock run did not start serving within 20000 ms');
          }
          await new Promise((resolve) => setTimeout(resolve, 100));
        }

        const body = JSON.stringify({ note: 'x'.repeat(4000) });
        for (let batch = 0; batch < 5; batch += 1) {
          await Promise.all(Array.from({ length: 100 }, () => fetch(`http://127.0.0.1:${port}/orders`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body
          }).then((response) => response.arrayBuffer())));
        }
        await new Promise((resolve) => setTimeout(resolve, 500));

        const signalledAt = Date.now();
        child.kill('SIGTERM');
        const code = await Promise.race([exited, new Promise((resolve) => setTimeout(() => resolve('still running'), STALLED_SHUTDOWN_LIMIT_MS))]);
        expect(code).toBe(0);
        expect(Date.now() - signalledAt).toBeLessThan(STALLED_SHUTDOWN_LIMIT_MS);
      } finally {
        child.kill('SIGKILL');
        child.stdout.destroy();
        await exited;
      }
    }, TEST_TIMEOUT);
  });

  describe('--delay', () => {
    const setFileDelay = (delay) => {
      const mockFile = path.join(workspaceDir, 'mocks', 'orders-api.yml');
      fs.writeFileSync(mockFile, fs.readFileSync(mockFile, 'utf8').replace(/(config:\n  port: \d+\n)/, `$1  delay: ${delay}\n`));
    };

    it.each(['-1', '1.5', 'abc', '2147483648'])('rejects --delay %s', async (delay) => {
      const result = await runMockCli(['mock', 'run', 'orders-api', '--delay', delay], workspaceDir);
      expect(result.code).toBe(255);
      expect(stripAnsi(result.stderr)).toContain('Use a whole number of milliseconds from 0 to 2147483647.');
    }, TEST_TIMEOUT);

    it('rejects --delay with no value', async () => {
      const result = await runMockCli(['mock', 'run', 'orders-api', '--delay'], workspaceDir);
      expect(result.code).toBe(255);
      expect(stripAnsi(result.stderr)).toContain('Invalid delay "".');
    }, TEST_TIMEOUT);

    it('starts with any delay the mock file sets, as the Bruno app does', async () => {
      setFileDelay(30000);

      runningMock = await startMock(['orders-api', '--port', String(await getFreePort())], workspaceDir);
      expect(runningMock.getOutput()).toContain('Responses delayed by 30000 ms');
    }, TEST_TIMEOUT);
  });
});
