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
  openMockServerSettings,
  startMockServer,
  stopMockServer
} from '../../pages';
import { buildTitleBarLocators } from '../../pages/app-shell/title-bar';

const WORKSPACE_NAME = 'MockFileFormatWorkspace';
const MOCK_SERVER_NAME = 'File Format Mock';
const MOCK_PORT = 4712;
const UPDATED_MOCK_PORT = 4713;

const PREFERENCES = JSON.stringify({
  preferences: {
    onboarding: { hasLaunchedBefore: true, hasSeenWelcomeModal: true }
  }
}, null, 2);

const WORKSPACE_YML = [
  'opencollection: 1.0.0',
  'info:',
  `  name: ${WORKSPACE_NAME}`,
  '  type: workspace',
  'collections:',
  'specs: []',
  'docs: \'\'',
  ''
].join('\n');

const URL_SOURCE = { type: 'openapi', url: 'https://api.example.com/openapi.json' };
const GRAPHQL_ROUTE = {
  info: { name: 'Cart query', type: 'graphql' },
  graphql: {
    request: { method: 'POST', url: '/graphql', operationType: 'query', operationName: 'GetCart' },
    response: { status: 200, body: { type: 'json', data: '{"data":{"cart":{"total":42}}}' } }
  }
};
const UNMODELLED_ORIGIN = { type: 'postman', collection: 'pets.json', item: 'List pets' };
const EXTENSIONS = { 'x-team': 'storefront' };

const MOCK_FILE = {
  mockserver: '2.0.0',
  info: { name: MOCK_SERVER_NAME, summary: 'Pets and carts', version: '1.2.0', type: 'mock' },
  config: { port: MOCK_PORT, source: URL_SOURCE },
  routes: [
    {
      info: { name: 'List pets', type: 'http' },
      http: {
        request: { method: 'GET', url: '/pets' },
        response: { status: 200, body: { type: 'json', data: '[{"id":1}]' } }
      },
      origin: UNMODELLED_ORIGIN,
      docs: 'Used by the pets page'
    },
    GRAPHQL_ROUTE
  ],
  extensions: EXTENSIONS
};

const readMockFile = (pathname: string) => jsyaml.load(fs.readFileSync(pathname, 'utf8')) as any;

test.describe('Mock server file format', () => {
  test('editing a mock server in the app keeps every field the app does not edit', async ({
    launchElectronApp,
    createTmpDir
  }) => {
    test.setTimeout(90000);

    const userDataPath = await createTmpDir('mock-server-file-format');
    fs.writeFileSync(path.join(userDataPath, 'preferences.json'), PREFERENCES);

    const workspacePath = await createTmpDir('mock-file-format-workspace');
    fs.writeFileSync(path.join(workspacePath, 'workspace.yml'), WORKSPACE_YML);
    const mockFilePath = path.join(workspacePath, 'mocks', 'file-format-mock.yml');
    fs.mkdirSync(path.dirname(mockFilePath), { recursive: true });
    // YAML is a superset of JSON, so the fixture is written as JSON to keep it exact.
    fs.writeFileSync(mockFilePath, JSON.stringify(MOCK_FILE, null, 2));

    const app = await launchElectronApp({ userDataPath });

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
        expect(readMockFile(mockFilePath)).toEqual(MOCK_FILE);
      });

      await test.step('Rename the http route in the app', async () => {
        await ms.tabResponses().click();
        await ms.responseOpenBtn('List pets').click();
        await ms.responseEditBtn().click();
        await ms.responseNameInput().fill('List all pets');
        await ms.responseSaveBtn().click();
        await expect(ms.responseTitle()).toHaveText('List all pets');
      });

      await test.step('The file is v2 and keeps every field the app does not edit', async () => {
        await expect.poll(() => readMockFile(mockFilePath).routes[0].info.name).toBe('List all pets');

        const file = readMockFile(mockFilePath);
        expect(file.mockserver).toBe('2.0.0');
        expect(file.info).toEqual(MOCK_FILE.info);
        expect(file.config).toEqual(MOCK_FILE.config);
        expect(file.extensions).toEqual(EXTENSIONS);
        expect(file.routes[0]).toEqual({
          ...MOCK_FILE.routes[0],
          info: { name: 'List all pets', type: 'http' }
        });
        expect(file.routes[1]).toEqual(GRAPHQL_ROUTE);
      });

      await openMockServerFromSidebar(page, MOCK_SERVER_NAME);
      await stopMockServer(page);

      await test.step('Change the port in the server settings', async () => {
        await openMockServerSettings(page, MOCK_SERVER_NAME);
        await ms.portInput().fill(String(UPDATED_MOCK_PORT));
        await ms.portInput().blur();
        await ms.modalSubmit().click();
        await expect(ms.createModal()).toBeHidden();
      });

      await test.step('The new port is saved and the unsupported source is kept', async () => {
        await expect.poll(() => readMockFile(mockFilePath).config.port).toBe(UPDATED_MOCK_PORT);

        const file = readMockFile(mockFilePath);
        expect(file.config.source).toEqual(URL_SOURCE);
        expect(file.routes[1]).toEqual(GRAPHQL_ROUTE);
        expect(file.extensions).toEqual(EXTENSIONS);
      });
    } finally {
      await closeElectronApp(app);
    }
  });
});

const LEGACY_MOCK_SERVER_NAME = 'Legacy Pets Mock';
const LEGACY_MOCK_PORT = 4714;

const LEGACY_MOCK_YML = [
  'info:',
  `  name: ${LEGACY_MOCK_SERVER_NAME}`,
  '  type: mock',
  '',
  'mock:',
  `  port: ${LEGACY_MOCK_PORT}`,
  '',
  'routes:',
  '  - name: List pets',
  '    request:',
  '      method: GET',
  '      url: /pets',
  '    response:',
  '      status: 200',
  '      body:',
  '        type: json',
  '        data: \'[{"id":1}]\'',
  '  - name: Tenant pets',
  '    request:',
  '      method: GET',
  '      url: /tenant-pets',
  '    response:',
  '      status: 200',
  '      body:',
  '        type: json',
  '        data: \'[{"id":2}]\'',
  '    rules:',
  '      operator: AND',
  '      conditions:',
  '        - target: header',
  '          key: x-tenant',
  '          operator: regex',
  '          value: ^acme',
  ''
].join('\n');

const LEGACY_SETTINGS_MOCK_SERVER_NAME = 'Legacy Settings Mock';
const LEGACY_SETTINGS_MOCK_PORT = 4715;
const LEGACY_SETTINGS_UPDATED_PORT = 4717;

const LEGACY_SETTINGS_MOCK_YML = [
  'info:',
  `  name: ${LEGACY_SETTINGS_MOCK_SERVER_NAME}`,
  '  type: mock',
  '',
  'mock:',
  `  port: ${LEGACY_SETTINGS_MOCK_PORT}`,
  '  delay: 50',
  '',
  'routes:',
  '  - name: Health',
  '    request:',
  '      method: GET',
  '      url: /health',
  '    response:',
  '      status: 200',
  '      body:',
  '        type: json',
  '        data: \'{"ok":true}\'',
  ''
].join('\n');

const CURRENT_MOCK_SERVER_NAME = 'Current Mock';
const CURRENT_MOCK_YML = [
  'mockserver: 2.0.0',
  '',
  'info:',
  `  name: ${CURRENT_MOCK_SERVER_NAME}`,
  '  type: mock',
  'config:',
  '  port: 4716',
  ''
].join('\n');

test.describe('Mock server files from earlier versions', () => {
  test('v1 and v2 servers load side by side, and a v1 server is upgraded with a backup on its first response or settings save', async ({
    launchElectronApp,
    createTmpDir
  }) => {
    test.setTimeout(90000);

    const userDataPath = await createTmpDir('mock-server-legacy-file');
    fs.writeFileSync(path.join(userDataPath, 'preferences.json'), PREFERENCES);

    const workspacePath = await createTmpDir('mock-legacy-file-workspace');
    fs.writeFileSync(path.join(workspacePath, 'workspace.yml'), WORKSPACE_YML);
    const mockFilePath = path.join(workspacePath, 'mocks', 'legacy-pets-mock.yml');
    const backupDir = path.join(workspacePath, 'mocks', '.backup');
    const backupPath = path.join(backupDir, 'legacy-pets-mock.v1.yml');
    const gitignorePath = path.join(workspacePath, '.gitignore');
    const settingsMockFilePath = path.join(workspacePath, 'mocks', 'legacy-settings-mock.yml');
    const settingsBackupPath = path.join(backupDir, 'legacy-settings-mock.v1.yml');
    const currentMockFilePath = path.join(workspacePath, 'mocks', 'current-mock.yml');
    fs.mkdirSync(path.dirname(mockFilePath), { recursive: true });
    fs.writeFileSync(mockFilePath, LEGACY_MOCK_YML);
    fs.writeFileSync(settingsMockFilePath, LEGACY_SETTINGS_MOCK_YML);
    fs.writeFileSync(currentMockFilePath, CURRENT_MOCK_YML);

    const app = await launchElectronApp({ userDataPath });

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
        expect(fs.readFileSync(mockFilePath, 'utf8')).toBe(LEGACY_MOCK_YML);
        expect(fs.readFileSync(settingsMockFilePath, 'utf8')).toBe(LEGACY_SETTINGS_MOCK_YML);
        expect(fs.readFileSync(currentMockFilePath, 'utf8')).toBe(CURRENT_MOCK_YML);
        expect(fs.existsSync(backupPath)).toBe(false);
        expect(fs.existsSync(settingsBackupPath)).toBe(false);
        expect(fs.existsSync(gitignorePath)).toBe(false);
      });

      await test.step('Rename a route in the app', async () => {
        await ms.tabResponses().click();
        await ms.responseOpenBtn('List pets').click();
        await ms.responseEditBtn().click();
        await ms.responseNameInput().fill('List all pets');
        await ms.responseSaveBtn().click();
        await expect(ms.responseTitle()).toHaveText('List all pets');
      });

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

        expect(fs.readFileSync(backupPath, 'utf8')).toBe(LEGACY_MOCK_YML);
        expect(fs.readFileSync(gitignorePath, 'utf8').split('\n')).toContain('mocks/.backup/');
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

      await test.step('Change the port of the other v1 server in its settings', async () => {
        await openMockServerSettings(page, LEGACY_SETTINGS_MOCK_SERVER_NAME);
        await ms.portInput().fill(String(LEGACY_SETTINGS_UPDATED_PORT));
        await ms.portInput().blur();
        await ms.modalSubmit().click();
        await expect(ms.createModal()).toBeHidden();
      });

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
        expect(fs.readFileSync(settingsBackupPath, 'utf8')).toBe(LEGACY_SETTINGS_MOCK_YML);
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
        expect(fs.readFileSync(currentMockFilePath, 'utf8')).toBe(CURRENT_MOCK_YML);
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
