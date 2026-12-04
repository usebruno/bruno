const { describe, it, expect, beforeEach, afterEach } = require('@jest/globals');
const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');
const { stripAnsi } = require('../helpers/strip-ansi');
const { copyFixtureToTmpDir, removeTmpDir } = require('../helpers/tmp-dir');
const { FIXTURE_DIR, TEST_TIMEOUT, getFreePort, runMockCli, startMock, waitFor } = require('./mock-helpers');

const readMockFile = (workspaceDir, name) => fs.readFileSync(path.join(workspaceDir, 'mocks', `${name}.yml`), 'utf8');

const runJson = async (args, cwd) => {
  const result = await runMockCli([...args, '--json'], cwd);
  if (result.code !== 0) {
    throw new Error(`bru ${args.join(' ')} exited with ${result.code}:\n${result.stderr}`);
  }
  return JSON.parse(result.stdout);
};

describe('bru mock create, sync and delete', () => {
  let workspaceDir;
  let runningMock;

  beforeEach(() => {
    workspaceDir = copyFixtureToTmpDir(FIXTURE_DIR, 'mock-manage');
  });

  afterEach(async () => {
    if (runningMock) {
      runningMock.child.kill('SIGKILL');
      await runningMock.exited;
      runningMock = null;
    }
    removeTmpDir(workspaceDir);
  });

  describe('bru mock create', () => {
    it('creates a mock from a collection\'s saved examples', async () => {
      const port = await getFreePort();
      const created = await runJson(['mock', 'create', 'orders', '--from-collection', 'collections/orders', '--port', String(port)], workspaceDir);

      expect(created).toMatchObject({
        name: 'orders',
        port,
        routeCount: 2,
        source: { type: 'collection', path: path.join(fs.realpathSync(workspaceDir), 'collections', 'orders') }
      });

      runningMock = await startMock(['orders'], workspaceDir);
      const found = await fetch(`${runningMock.baseUrl}/orders/1`);
      expect(found.status).toBe(200);
      expect(await found.json()).toEqual({ id: 1 });
      expect((await fetch(`${runningMock.baseUrl}/orders/9`)).status).toBe(404);
    }, TEST_TIMEOUT);

    it('creates a mock from an unregistered spec and adds the spec to workspace.yml', async () => {
      const created = await runJson(['mock', 'create', 'pets', '--from-spec', 'specs/pets.yml'], workspaceDir);
      expect(created).toMatchObject({ name: 'pets', routeCount: 3, source: { type: 'spec' } });

      const workspace = yaml.load(fs.readFileSync(path.join(workspaceDir, 'workspace.yml'), 'utf8'));
      expect(workspace.specs).toEqual([{ name: 'Pets API', path: 'specs/pets.yml' }]);

      await runJson(['mock', 'create', 'pets-again', '--from-spec', 'specs/pets.yml'], workspaceDir);
      const workspaceAfter = yaml.load(fs.readFileSync(path.join(workspaceDir, 'workspace.yml'), 'utf8'));
      expect(workspaceAfter.specs).toHaveLength(1);
    }, TEST_TIMEOUT);

    it('warns when the collection is not listed in workspace.yml, and not when it is', async () => {
      const unlisted = await runMockCli(['mock', 'create', 'unlisted', '--from-collection', 'collections/orders'], workspaceDir);
      expect(unlisted.code).toBe(0);
      expect(stripAnsi(unlisted.stdout)).toContain('isn\'t listed in workspace.yml');

      const workspaceFile = path.join(workspaceDir, 'workspace.yml');
      fs.writeFileSync(workspaceFile, fs.readFileSync(workspaceFile, 'utf8').replace('collections:\n', 'collections:\n  - name: orders\n    path: collections/orders\n'));

      const listed = await runMockCli(['mock', 'create', 'listed', '--from-collection', 'collections/orders'], workspaceDir);
      expect(listed.code).toBe(0);
      expect(stripAnsi(listed.stdout)).not.toContain('isn\'t listed in workspace.yml');
    }, TEST_TIMEOUT);

    it('creates an empty mock with a delay', async () => {
      const created = await runJson(['mock', 'create', 'sandbox', '--empty', '--port', '4999', '--delay', '50'], workspaceDir);
      expect(created).toMatchObject({ name: 'sandbox', port: 4999, delay: 50, routeCount: 0, source: { type: 'manual', path: null } });
    }, TEST_TIMEOUT);

    it.each([
      ['no source', ['mock', 'create', 'x'], 255],
      ['two sources', ['mock', 'create', 'x', '--empty', '--from-spec', 'specs/pets.yml'], 255],
      ['a name that already exists', ['mock', 'create', 'orders-api', '--empty'], 255],
      ['a missing spec', ['mock', 'create', 'x', '--from-spec', 'missing.yml'], 5],
      ['a folder that is not a collection', ['mock', 'create', 'x', '--from-collection', 'specs'], 4]
    ])('rejects %s', async (_label, args, exitCode) => {
      const result = await runMockCli(args, workspaceDir);
      expect(result.code).toBe(exitCode);
      expect(fs.existsSync(path.join(workspaceDir, 'mocks', 'x.yml'))).toBe(false);
    }, TEST_TIMEOUT);
  });

  describe('bru mock sync', () => {
    it('reports changes with --dry-run without writing, then applies them', async () => {
      await runJson(['mock', 'create', 'orders', '--from-collection', 'collections/orders'], workspaceDir);
      const requestFile = path.join(workspaceDir, 'collections', 'orders', 'get-order.yml');
      fs.writeFileSync(requestFile, fs.readFileSync(requestFile, 'utf8').replace('\'{"id":1}\'', '\'{"id":1,"status":"paid"}\''));
      const before = readMockFile(workspaceDir, 'orders');

      const preview = await runJson(['mock', 'sync', 'orders', '--dry-run'], workspaceDir);
      expect(preview).toEqual({ name: 'orders', dryRun: true, added: [], updated: ['Found (mock)'], unchanged: 1 });
      expect(readMockFile(workspaceDir, 'orders')).toBe(before);

      const synced = await runJson(['mock', 'sync', 'orders'], workspaceDir);
      expect(synced).toMatchObject({ dryRun: false, updated: ['Found (mock)'] });
      expect(readMockFile(workspaceDir, 'orders')).toContain('"status":"paid"');

      const again = await runJson(['mock', 'sync', 'orders'], workspaceDir);
      expect(again).toMatchObject({ added: [], updated: [], unchanged: 2 });
    }, TEST_TIMEOUT);

    it('exits 255 for a mock with no source', async () => {
      const result = await runMockCli(['mock', 'sync', 'orders-api'], workspaceDir);
      expect(result.code).toBe(255);
      expect(stripAnsi(result.stderr)).toContain('no collection or spec to sync from');
    }, TEST_TIMEOUT);
  });

  describe('bru mock delete', () => {
    it('deletes the mock file with --yes', async () => {
      const deleted = await runJson(['mock', 'delete', 'orders-api', '--yes'], workspaceDir);
      expect(deleted).toMatchObject({ name: 'orders-api', deleted: true });
      expect(fs.existsSync(path.join(workspaceDir, 'mocks', 'orders-api.yml'))).toBe(false);
    }, TEST_TIMEOUT);

    it('refuses to delete without --yes when there is no terminal to ask', async () => {
      const result = await runMockCli(['mock', 'delete', 'orders-api'], workspaceDir);
      expect(result.code).toBe(255);
      expect(fs.existsSync(path.join(workspaceDir, 'mocks', 'orders-api.yml'))).toBe(true);
    }, TEST_TIMEOUT);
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
