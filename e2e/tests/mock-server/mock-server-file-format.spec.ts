import path from 'path';
import fs from 'fs';
import jsyaml from 'js-yaml';
import { test, expect, closeElectronApp } from '../../playwright';
import { waitForReadyPage } from '../../utils';
import {
  openWorkspaceFromDialog,
  buildMockServerLocators,
  deleteMockServerFromSidebar,
  openMockServerFromSidebar,
  renameMockResponse,
  setMockServerPort,
  startMockServer,
  stopMockServer
} from '../../pages';
import { buildTitleBarLocators } from '../../pages/app-shell/title-bar';

const WORKSPACE_FIXTURES = path.join(__dirname, 'fixtures', 'workspaces');
const WORKSPACE_NAME = 'MockFileFormatWorkspace';

// Each test edits its own copy of a fixture workspace, so the fixtures stay pristine.
const seedWorkspace = async (createTmpDir: (tag?: string) => Promise<string>, fixture: string) => {
  const workspacePath = await createTmpDir(`mock-${fixture}-workspace`);
  fs.cpSync(path.join(WORKSPACE_FIXTURES, fixture), workspacePath, { recursive: true });
  return workspacePath;
};

const readMockFile = (pathname: string) => jsyaml.load(fs.readFileSync(pathname, 'utf8')) as any;

test.describe('Mock server file format', () => {
  const MOCK_SERVER_NAME = 'File Format Mock';
  const MOCK_PORT = 4712;
  const UPDATED_MOCK_PORT = 4713;

  test('editing a mock server in the app keeps every field the app does not edit', async ({
    launchElectronApp,
    createTmpDir
  }) => {
    test.setTimeout(90000);

    // fixtures/workspaces/file-format holds fields this version reads but has no UI for: an OpenAPI URL
    // source, a GraphQL route, an unknown origin kind, route docs, extensions, summary and version.
    const workspacePath = await seedWorkspace(createTmpDir, 'file-format');
    const mockFilePath = path.join(workspacePath, 'mocks', 'file-format-mock.yml');
    const original = readMockFile(mockFilePath);

    const app = await launchElectronApp();

    try {
      const page = await waitForReadyPage(app);
      const titleBar = buildTitleBarLocators(page);
      const ms = buildMockServerLocators(page);

      await test.step('Open the workspace and start the mock server', async () => {
        await openWorkspaceFromDialog(app, page, workspacePath);
        await expect(titleBar.activeWorkspaceName()).toHaveText(WORKSPACE_NAME, { timeout: 10000 });
        await openMockServerFromSidebar(page, MOCK_SERVER_NAME);
        await startMockServer(page);
        await expect(ms.statusText()).toContainText(`Running on port ${MOCK_PORT}`);
      });

      await test.step('The http route is served and the graphql route is not', async () => {
        const pets = await fetch(`http://127.0.0.1:${MOCK_PORT}/pets`);
        expect(pets.status).toBe(200);
        expect(await pets.json()).toEqual([{ id: 1 }]);

        const cart = await fetch(`http://127.0.0.1:${MOCK_PORT}/graphql`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ query: 'query GetCart { cart { total } }', operationName: 'GetCart' })
        });
        expect(cart.status).toBe(404);
      });

      await test.step('Opening the server does not rewrite its file', async () => {
        expect(readMockFile(mockFilePath)).toEqual(original);
      });

      await test.step('The GraphQL route is listed read-only, not as an editable GET route', async () => {
        await ms.tabResponses().click();
        await expect(ms.responseUnsupportedRow('Cart query')).toContainText('graphql route · not supported in this version');
        await expect(ms.responseOpenBtn('Cart query')).toHaveCount(0);
      });

      await renameMockResponse(page, 'List pets', 'List all pets');

      await test.step('The file is v2 and keeps every field the app does not edit', async () => {
        await expect.poll(() => readMockFile(mockFilePath).routes[0].info.name).toBe('List all pets');

        const file = readMockFile(mockFilePath);
        expect(file.mockserver).toBe('2.0.0');
        expect(file.info).toEqual(original.info);
        expect(file.config).toEqual(original.config);
        expect(file.extensions).toEqual(original.extensions);
        expect(file.routes[0]).toEqual({
          ...original.routes[0],
          info: { name: 'List all pets', type: 'http' }
        });
        expect(file.routes[1]).toEqual(original.routes[1]);
      });

      await openMockServerFromSidebar(page, MOCK_SERVER_NAME);
      await stopMockServer(page);
      await setMockServerPort(page, MOCK_SERVER_NAME, UPDATED_MOCK_PORT);

      await test.step('The new port is saved and the unsupported source is kept', async () => {
        await expect.poll(() => readMockFile(mockFilePath).config.port).toBe(UPDATED_MOCK_PORT);

        const file = readMockFile(mockFilePath);
        expect(file.config.source).toEqual(original.config.source);
        expect(file.routes[1]).toEqual(original.routes[1]);
        expect(file.extensions).toEqual(original.extensions);
      });
    } finally {
      await closeElectronApp(app);
    }
  });
});

// TODO(remove in next major): legacy mock server v1 migration.
test.describe('Mock server files from earlier versions', () => {
  const LEGACY_MOCK_SERVER_NAME = 'Legacy Pets Mock';
  const LEGACY_MOCK_PORT = 4714;
  const LEGACY_SETTINGS_MOCK_SERVER_NAME = 'Legacy Settings Mock';
  const LEGACY_SETTINGS_UPDATED_PORT = 4717;
  const CURRENT_MOCK_SERVER_NAME = 'Current Mock';

  test('v1 and v2 servers load side by side, and a v1 server is upgraded with a backup on its first response or settings save', async ({
    launchElectronApp,
    createTmpDir
  }) => {
    test.setTimeout(90000);

    // fixtures/workspaces/legacy-formats: two files exactly as Bruno v4.2–v4.4 wrote them, plus one v2 file.
    const workspacePath = await seedWorkspace(createTmpDir, 'legacy-formats');
    const mockFilePath = path.join(workspacePath, 'mocks', 'legacy-pets-mock.yml');
    const settingsMockFilePath = path.join(workspacePath, 'mocks', 'legacy-settings-mock.yml');
    const currentMockFilePath = path.join(workspacePath, 'mocks', 'current-mock.yml');
    const backupDir = path.join(workspacePath, 'mocks', '.backup');
    const backupPath = path.join(backupDir, 'legacy-pets-mock.v1.yml');
    const settingsBackupPath = path.join(backupDir, 'legacy-settings-mock.v1.yml');
    const gitignorePath = path.join(workspacePath, '.gitignore');
    const backupGitignorePath = path.join(backupDir, '.gitignore');
    const legacyOriginal = fs.readFileSync(mockFilePath, 'utf8');
    const settingsOriginal = fs.readFileSync(settingsMockFilePath, 'utf8');
    const currentOriginal = fs.readFileSync(currentMockFilePath, 'utf8');

    const app = await launchElectronApp();

    try {
      const page = await waitForReadyPage(app);
      const titleBar = buildTitleBarLocators(page);
      const ms = buildMockServerLocators(page);

      await test.step('Both v1 servers and the v2 server are listed', async () => {
        await openWorkspaceFromDialog(app, page, workspacePath);
        await expect(titleBar.activeWorkspaceName()).toHaveText(WORKSPACE_NAME, { timeout: 10000 });
        await openMockServerFromSidebar(page, LEGACY_MOCK_SERVER_NAME);
        await expect(ms.sidebarItem(LEGACY_SETTINGS_MOCK_SERVER_NAME)).toBeVisible();
        await expect(ms.sidebarItem(CURRENT_MOCK_SERVER_NAME)).toBeVisible();
      });

      await test.step('A v1 server starts', async () => {
        await startMockServer(page);
        await expect(ms.statusText()).toContainText(`Running on port ${LEGACY_MOCK_PORT}`);
      });

      await test.step('Routes and rules behave as they did in v1', async () => {
        const pets = await fetch(`http://127.0.0.1:${LEGACY_MOCK_PORT}/pets`);
        expect(pets.status).toBe(200);
        expect(await pets.json()).toEqual([{ id: 1 }]);

        const matching = await fetch(`http://127.0.0.1:${LEGACY_MOCK_PORT}/tenant-pets`, { headers: { 'x-tenant': 'acme-eu' } });
        expect(matching.status).toBe(200);
        expect(await matching.json()).toEqual([{ id: 2 }]);

        const notMatching = await fetch(`http://127.0.0.1:${LEGACY_MOCK_PORT}/tenant-pets`, { headers: { 'x-tenant': 'globex' } });
        expect(notMatching.status).toBe(404);
      });

      await test.step('Loading and serving leaves every file untouched', async () => {
        expect(fs.readFileSync(mockFilePath, 'utf8')).toBe(legacyOriginal);
        expect(fs.readFileSync(settingsMockFilePath, 'utf8')).toBe(settingsOriginal);
        expect(fs.readFileSync(currentMockFilePath, 'utf8')).toBe(currentOriginal);
        expect(fs.existsSync(backupPath)).toBe(false);
        expect(fs.existsSync(settingsBackupPath)).toBe(false);
        expect(fs.existsSync(gitignorePath)).toBe(false);
      });

      await renameMockResponse(page, 'List pets', 'List all pets');

      await test.step('The file is now v2, the original is backed up and the backup is git-ignored', async () => {
        await expect.poll(() => readMockFile(mockFilePath).mockserver).toBe('2.0.0');

        const file = readMockFile(mockFilePath);
        expect(file.info).toEqual({ name: LEGACY_MOCK_SERVER_NAME, type: 'mock' });
        expect(file.config).toEqual({ port: LEGACY_MOCK_PORT });
        expect(file.routes.map((route: any) => route.info.name)).toEqual(['List all pets', 'Tenant pets']);
        expect(file.routes[1].match).toEqual({
          operation: 'all',
          conditions: [{ source: 'header', key: 'x-tenant', operator: 'matches', value: '^acme' }]
        });

        expect(fs.readFileSync(backupPath, 'utf8')).toBe(legacyOriginal);
        expect(fs.readFileSync(backupGitignorePath, 'utf8')).toBe('*\n');
        expect(fs.existsSync(gitignorePath)).toBe(false);
      });

      await test.step('The upgraded server still serves the same responses', async () => {
        await openMockServerFromSidebar(page, LEGACY_MOCK_SERVER_NAME);
        await expect(ms.statusText()).toContainText(`Running on port ${LEGACY_MOCK_PORT}`);

        const pets = await fetch(`http://127.0.0.1:${LEGACY_MOCK_PORT}/pets`);
        expect(await pets.json()).toEqual([{ id: 1 }]);

        const matching = await fetch(`http://127.0.0.1:${LEGACY_MOCK_PORT}/tenant-pets`, { headers: { 'x-tenant': 'acme-eu' } });
        expect(await matching.json()).toEqual([{ id: 2 }]);

        await stopMockServer(page);
      });

      await setMockServerPort(page, LEGACY_SETTINGS_MOCK_SERVER_NAME, LEGACY_SETTINGS_UPDATED_PORT);

      await test.step('A settings save also upgrades the v1 file to v2 with a backup', async () => {
        await expect.poll(() => readMockFile(settingsMockFilePath).mockserver).toBe('2.0.0');

        const file = readMockFile(settingsMockFilePath);
        expect(file.info).toEqual({ name: LEGACY_SETTINGS_MOCK_SERVER_NAME, type: 'mock' });
        expect(file.config).toEqual({ port: LEGACY_SETTINGS_UPDATED_PORT, delay: 50 });
        expect(file.routes).toEqual([{
          info: { name: 'Health', type: 'http' },
          http: {
            request: { method: 'GET', url: '/health' },
            response: { status: 200, body: { type: 'json', data: '{"ok":true}' } }
          }
        }]);
        expect(fs.readFileSync(settingsBackupPath, 'utf8')).toBe(settingsOriginal);
      });

      await test.step('The upgraded settings server serves on its new port', async () => {
        await openMockServerFromSidebar(page, LEGACY_SETTINGS_MOCK_SERVER_NAME);
        await startMockServer(page);
        await expect(ms.statusText()).toContainText(`Running on port ${LEGACY_SETTINGS_UPDATED_PORT}`);

        const health = await fetch(`http://127.0.0.1:${LEGACY_SETTINGS_UPDATED_PORT}/health`);
        expect(await health.json()).toEqual({ ok: true });

        await stopMockServer(page);
      });

      await test.step('The v2 server was never rewritten or backed up', async () => {
        expect(fs.readFileSync(currentMockFilePath, 'utf8')).toBe(currentOriginal);
        expect(fs.existsSync(path.join(backupDir, 'current-mock.v1.yml'))).toBe(false);
      });

      await test.step('Deleting the server removes its file and its backup', async () => {
        await deleteMockServerFromSidebar(page, LEGACY_MOCK_SERVER_NAME);

        await expect.poll(() => fs.existsSync(mockFilePath)).toBe(false);
        await expect.poll(() => fs.existsSync(backupPath)).toBe(false);
      });
    } finally {
      await closeElectronApp(app);
    }
  });
});
