const { describe, it, expect, beforeEach, afterEach } = require('@jest/globals');
const fs = require('fs');
const path = require('path');
const { stripAnsi } = require('../helpers/strip-ansi');
const { copyFixtureToTmpDir, removeTmpDir } = require('../helpers/tmp-dir');
const { FIXTURE_DIR, TEST_TIMEOUT, getFreePort, runMockCli, startMock, waitFor } = require('./mock-helpers');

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
    it('reloads the routes when the mock file changes with --watch', async () => {
      const port = await getFreePort();
      runningMock = await startMock(['orders-api', '--port', String(port), '--watch'], workspaceDir);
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
        headers: { 'Authorization': 'Bearer secret-token', 'Content-Type': 'application/json', 'X-Trace': 't1' },
        body: JSON.stringify({ status: 'draft', card: { token: 'secret-card' } })
      });
      await fetch(`${runningMock.baseUrl}/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain' },
        body: JSON.stringify({ note: 'ok', refresh_token: 'secret-text' })
      });

      await waitFor(() => runningMock.getOutput().includes('"note":"ok"'));
      const output = runningMock.getOutput();
      expect(output).toContain('authorization: [redacted]');
      expect(output).toContain('x-trace: t1');
      expect(output).toContain('page: 2');
      expect(output).toContain('api_key: [redacted]');
      expect(output).toContain('{"status":"draft","card":{"token":"[redacted]"}}');
      expect(output).toContain('{"note":"ok","refresh_token":"[redacted]"}');
      expect(output).not.toContain('secret-');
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

  describe('--delay limit', () => {
    const setFileDelay = (delay) => {
      const mockFile = path.join(workspaceDir, 'mocks', 'orders-api.yml');
      fs.writeFileSync(mockFile, fs.readFileSync(mockFile, 'utf8').replace(/(config:\n  port: \d+\n)/, `$1  delay: ${delay}\n`));
    };

    it('rejects a --delay above 20000 ms', async () => {
      const result = await runMockCli(['mock', 'run', 'orders-api', '--delay', '20001'], workspaceDir);
      expect(result.code).toBe(255);
      expect(stripAnsi(result.stderr)).toContain('Delay must be 20000 ms or less');
    }, TEST_TIMEOUT);

    it('refuses a mock file whose delay is above 20000 ms, unless --delay overrides it', async () => {
      setFileDelay(30000);

      const refused = await runMockCli(['mock', 'run', 'orders-api'], workspaceDir);
      expect(refused.code).toBe(255);
      expect(stripAnsi(refused.stderr)).toContain(`Delay must be 20000 ms or less. ${path.join('mocks', 'orders-api.yml')} sets 30000 ms`);

      runningMock = await startMock(['orders-api', '--port', String(await getFreePort()), '--delay', '100'], workspaceDir);
      expect((await fetch(`${runningMock.baseUrl}/orders`)).status).toBe(200);
    }, TEST_TIMEOUT);
  });
});
