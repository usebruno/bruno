const { describe, it, expect, beforeEach, afterEach } = require('@jest/globals');
const fs = require('fs');
const path = require('path');
const { copyFixtureToTmpDir, removeTmpDir } = require('../helpers/tmp-dir');
const { FIXTURE_DIR, TEST_TIMEOUT, getFreePort, startMock, waitFor } = require('./mock-helpers');

describe('bru mock run --watch and --verbose', () => {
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

      await waitFor(() => runningMock.getOutput().includes('body'));
      const output = runningMock.getOutput();
      expect(output).toContain('authorization: [redacted]');
      expect(output).toContain('x-trace: t1');
      expect(output).toContain('page: 2');
      expect(output).toContain('api_key: [redacted]');
      expect(output).toContain('{"status":"draft","card":{"token":"[redacted]"}}');
      expect(output).not.toContain('secret-');
    }, TEST_TIMEOUT);
  });
});
