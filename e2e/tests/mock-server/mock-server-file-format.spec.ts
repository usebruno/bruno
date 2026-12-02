import path from 'path';
import fs from 'fs';
import jsyaml from 'js-yaml';
import { test, expect, closeElectronApp } from '../../playwright';
import { waitForReadyPage } from '../../utils';
import {
  openWorkspaceFromDialog,
  buildMockServerLocators,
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
