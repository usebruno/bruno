const { describe, it, expect, beforeEach, afterEach } = require('@jest/globals');
const fs = require('fs');
const path = require('path');
const { stripAnsi } = require('../helpers/strip-ansi');
const { copyFixtureToTmpDir, createTmpDir, removeTmpDir } = require('../helpers/tmp-dir');
const { FIXTURE_DIR, TEST_TIMEOUT, homeEnv, runMockCli } = require('./mock-helpers');

const isCaseInsensitiveFilesystem = fs.existsSync(__filename.toUpperCase());

describe('bru mock', () => {
  let workspaceDir;

  beforeEach(() => {
    workspaceDir = copyFixtureToTmpDir(FIXTURE_DIR, 'mock');
  });

  afterEach(() => {
    removeTmpDir(workspaceDir);
  });

  describe('bru mock list', () => {
    it('prints the mock servers as JSON', async () => {
      const result = await runMockCli(['mock', 'list', '-j'], workspaceDir);
      expect(result.code).toBe(0);

      const mocks = JSON.parse(result.stdout);
      expect(mocks.map(({ name, port, routeCount, source }) => ({ name, port, routeCount, source }))).toEqual([
        { name: 'no-port', port: null, routeCount: 2, source: { type: 'manual', path: null } },
        { name: 'orders-api', port: 4321, routeCount: 2, source: { type: 'manual', path: null } }
      ]);
    }, TEST_TIMEOUT);

    it('skips an unreadable mock file with a warning', async () => {
      fs.writeFileSync(path.join(workspaceDir, 'mocks', 'broken.yml'), 'info: [\n  bad');
      const result = await runMockCli(['mock', 'list', '--json'], workspaceDir);
      expect(result.code).toBe(0);
      expect(JSON.parse(result.stdout)).toHaveLength(2);
      expect(stripAnsi(result.stderr)).toContain('Skipped unreadable mock file');
    }, TEST_TIMEOUT);
  });

  describe('names read from mock files', () => {
    it('prints a mock name without the terminal control characters it contains', async () => {
      const mockFile = path.join(workspaceDir, 'mocks', 'orders-api.yml');
      fs.writeFileSync(mockFile, fs.readFileSync(mockFile, 'utf8').replace('name: orders-api', 'name: "orders\\e[2J\\e[1;1Hevil"'));

      for (const args of [['mock', 'list'], ['mock', 'info', path.join('mocks', 'orders-api.yml')]]) {
        // Colour off, so any escape character left in stdout came from the mock name.
        const result = await runMockCli(args, workspaceDir, { ...homeEnv(path.join(workspaceDir, '.home')), FORCE_COLOR: '0' });
        expect(result.code).toBe(0);
        expect(result.stdout).not.toContain('\u001b');
        expect(result.stdout).toContain('orders[2J[1;1Hevil');
      }
    }, TEST_TIMEOUT);
  });

  describe('bru mock info', () => {
    (process.platform === 'win32' ? it.skip : it)('finds a mock by file path when the file is a symlink, as it does by name', async () => {
      const outsideDir = createTmpDir('mock-linked');
      const linkedFile = path.join(workspaceDir, 'mocks', 'linked.yml');

      try {
        const target = path.join(outsideDir, 'target.yml');
        fs.writeFileSync(target, fs.readFileSync(path.join(workspaceDir, 'mocks', 'orders-api.yml'), 'utf8').replace('name: orders-api', 'name: linked-api'));
        fs.symlinkSync(target, linkedFile);

        const byName = await runMockCli(['mock', 'info', 'linked-api', '--json'], workspaceDir);
        const byPath = await runMockCli(['mock', 'info', path.join('mocks', 'linked.yml'), '--json'], workspaceDir);
        expect(byName.code).toBe(0);
        expect(byPath.code).toBe(0);
        expect(JSON.parse(byPath.stdout)).toEqual(JSON.parse(byName.stdout));
      } finally {
        removeTmpDir(outsideDir);
      }
    }, TEST_TIMEOUT);

    (process.platform === 'win32' ? it.skip : it)('finds a mock by file path through a link to the mocks folder', async () => {
      const aliasDir = createTmpDir('mock-alias');
      const alias = path.join(aliasDir, 'alias');
      fs.symlinkSync(path.join(workspaceDir, 'mocks'), alias);

      try {
        const byName = await runMockCli(['mock', 'info', 'orders-api', '--json'], workspaceDir);
        const byAlias = await runMockCli(['mock', 'info', path.join(alias, 'orders-api.yml'), '--json'], workspaceDir);
        expect(byAlias.code).toBe(0);
        expect(JSON.parse(byAlias.stdout).name).toBe(JSON.parse(byName.stdout).name);
      } finally {
        removeTmpDir(aliasDir);
      }
    }, TEST_TIMEOUT);

    (isCaseInsensitiveFilesystem ? it : it.skip)('finds a mock by file path when the mocks folder is spelled with different case on disk', async () => {
      fs.renameSync(path.join(workspaceDir, 'mocks'), path.join(workspaceDir, 'mocks-renaming'));
      fs.renameSync(path.join(workspaceDir, 'mocks-renaming'), path.join(workspaceDir, 'Mocks'));

      const byName = await runMockCli(['mock', 'info', 'orders-api', '--json'], workspaceDir);
      expect(byName.code).toBe(0);
      for (const folder of ['mocks', 'Mocks']) {
        const byPath = await runMockCli(['mock', 'info', path.join(folder, 'orders-api.yml'), '--json'], workspaceDir);
        expect(byPath.code).toBe(0);
        expect(JSON.parse(byPath.stdout)).toEqual(JSON.parse(byName.stdout));
      }
    }, TEST_TIMEOUT);

    it('prints a mock server and its routes as JSON, found by file path', async () => {
      const result = await runMockCli(['mock', 'info', path.join('mocks', 'orders-api.yml'), '-j'], workspaceDir);
      expect(result.code).toBe(0);

      const mock = JSON.parse(result.stdout);
      expect(mock).toMatchObject({ name: 'orders-api', port: 4321, delay: 0 });
      expect(mock).not.toHaveProperty('file');
      expect(path.isAbsolute(mock.filePath)).toBe(true);
      expect(fs.realpathSync(mock.filePath)).toBe(fs.realpathSync(path.join(workspaceDir, 'mocks', 'orders-api.yml')));
      expect(mock.routes.map(({ method, path: routePath }) => `${method} ${routePath}`)).toEqual(['GET /orders', 'GET /orders/:id']);
      const [listRoute, adminRoute] = mock.routes;
      expect(listRoute.defaultResponseUid).toBe(listRoute.responses[0].uid);
      expect(adminRoute.defaultResponseUid).toBeNull();
      expect(listRoute).not.toHaveProperty('defaultResponse');
      expect(listRoute).not.toHaveProperty('responseCount');
    }, TEST_TIMEOUT);

    it('refuses a name shared by two mock files and lists both, while a file path still selects one', async () => {
      const mocksDir = path.join(workspaceDir, 'mocks');
      fs.copyFileSync(path.join(mocksDir, 'orders-api.yml'), path.join(mocksDir, 'orders-api-copy.yml'));

      const byName = await runMockCli(['mock', 'info', 'orders-api'], workspaceDir);
      expect(byName.code).toBe(255);
      const message = stripAnsi(byName.stderr);
      expect(message).toContain('More than one mock server is named "orders-api"');
      expect(message).toContain(path.join('mocks', 'orders-api.yml'));
      expect(message).toContain(path.join('mocks', 'orders-api-copy.yml'));

      const byPath = await runMockCli(['mock', 'info', path.join('mocks', 'orders-api-copy.yml'), '--json'], workspaceDir);
      expect(byPath.code).toBe(0);
      expect(JSON.parse(byPath.stdout)).toMatchObject({ name: 'orders-api', filePath: expect.stringContaining('orders-api-copy.yml') });
    }, TEST_TIMEOUT);

    it('finds a mock whose name contains a slash by its name, and still reports a missing file path', async () => {
      const mocksDir = path.join(workspaceDir, 'mocks');
      const content = fs.readFileSync(path.join(mocksDir, 'orders-api.yml'), 'utf8').replace('name: orders-api', 'name: v1/orders');
      fs.writeFileSync(path.join(mocksDir, 'v1-orders.yml'), content);

      const byName = await runMockCli(['mock', 'info', 'v1/orders', '--json'], workspaceDir);
      expect(byName.code).toBe(0);
      expect(JSON.parse(byName.stdout)).toMatchObject({ name: 'v1/orders', filePath: expect.stringContaining('v1-orders.yml') });

      const missingFile = await runMockCli(['mock', 'info', path.join('mocks', 'missing.yml')], workspaceDir);
      expect(missingFile.code).toBe(5);
      expect(stripAnsi(missingFile.stderr)).toContain('Mock file not found');
    }, TEST_TIMEOUT);

    it('prints a JSON error and exits 18 for an unknown mock server', async () => {
      const result = await runMockCli(['mock', 'info', 'unknown', '--json'], workspaceDir);
      expect(result.code).toBe(18);
      expect(JSON.parse(result.stderr)).toMatchObject({ code: 18 });
    }, TEST_TIMEOUT);
  });
});
