import { test, expect } from '../../../playwright';
import * as fs from 'fs';
import * as path from 'path';
import {
  buildCommonLocators,
  closeAllCollections,
  expandFolder,
  expectAuthState,
  importCollection,
  openCollectionSettings,
  openfolder,
  openInheritedAuth,
  openRequest,
  selectCollectionPaneTab,
  selectfolderPaneTab,
  selectRequestPaneTab
} from '../../../pages';
import { AUTH_MODE_LABELS } from '../../../constants';

const BEARER_AUTH = {
  mode: AUTH_MODE_LABELS.BEARER,
  fields: { Token: '{{token}}' }
};

const API_KEY_AUTH = {
  mode: AUTH_MODE_LABELS.APIKEY,
  fields: {
    Key: 'X-API-Key',
    Value: '{{apiKey}}'
  }
};

const BASIC_AUTH = {
  mode: AUTH_MODE_LABELS.BASIC,
  fields: {
    Username: '{{username}}',
    Password: '{{password}}'
  }
};

const NO_AUTH = {
  mode: AUTH_MODE_LABELS.NONE
};

test.describe('Import OpenAPI with auth inheritance', () => {
  test.describe.configure({ timeout: 60_000 });

  test.afterEach(async ({ page }) => {
    await closeAllCollections(page);
  });

  test('TC-8575: Verify the folder and requests inherit the collection bearer token when Inherit authentication from collection folder is off during import', { tag: '@sanity' }, async ({ page, createTmpDir }) => {
    const locators = buildCommonLocators(page);
    const collectionName = 'Global Bearer API';
    const globalBearerOpenApiFile = path.resolve(__dirname, 'fixtures', 'openapi-global-bearer.yml');

    await importCollection(page, globalBearerOpenApiFile, await createTmpDir('global-bearer-import-off'), {
      expectedCollectionName: collectionName,
      authPlacement: 'request'
    });

    await test.step('Collection auth is Bearer Token', async () => {
      await openCollectionSettings(page, collectionName);
      await selectCollectionPaneTab(page, 'auth');
      await expectAuthState(page, BEARER_AUTH.mode, BEARER_AUTH.fields);
    });

    await test.step('Folder inherits collection Bearer Token', async () => {
      await openfolder(page, collectionName, 'Pets');
      await selectfolderPaneTab(page, 'auth');
      await expectAuthState(page, AUTH_MODE_LABELS.INHERIT, BEARER_AUTH.fields);
      await expect(locators.auth.inheritedSource('Collection')).toBeVisible();
      await expect(locators.auth.inheritedMode()).toHaveText(BEARER_AUTH.mode);
    });

    await test.step('Request inherits collection Bearer Token', async () => {
      await openInheritedAuth(page, collectionName, 'List pets', BEARER_AUTH.mode, 'Pets');
      await expectAuthState(page, AUTH_MODE_LABELS.INHERIT, BEARER_AUTH.fields);
      await expect(locators.auth.inheritedSource('Collection')).toBeVisible();
    });
  });

  test('TC-8576: Verify the folder and requests inherit the collection bearer token when Inherit authentication from collection folder is on and check for spec updates is off during import', { tag: '@sanity' }, async ({ page, createTmpDir }) => {
    const locators = buildCommonLocators(page);
    const collectionName = 'Global Bearer API';
    const globalBearerOpenApiFile = path.resolve(__dirname, 'fixtures', 'openapi-global-bearer.yml');
    const importDir = await createTmpDir('global-bearer-import-on');

    await importCollection(page, globalBearerOpenApiFile, importDir, {
      expectedCollectionName: collectionName,
      authPlacement: 'collection',
      checkForSpecUpdates: false
    });

    await test.step('Collection auth is Bearer Token', async () => {
      await openCollectionSettings(page, collectionName);
      await selectCollectionPaneTab(page, 'auth');
      await expectAuthState(page, BEARER_AUTH.mode, BEARER_AUTH.fields);
    });

    await test.step('Folder inherits collection Bearer Token', async () => {
      await openfolder(page, collectionName, 'Pets');
      await selectfolderPaneTab(page, 'auth');
      await expectAuthState(page, AUTH_MODE_LABELS.INHERIT, BEARER_AUTH.fields);
      await expect(locators.auth.inheritedSource('Collection')).toBeVisible();
      await expect(locators.auth.inheritedMode()).toHaveText(BEARER_AUTH.mode);
    });

    await test.step('Request inherits collection Bearer Token', async () => {
      await openInheritedAuth(page, collectionName, 'List pets', BEARER_AUTH.mode, 'Pets');
      await expectAuthState(page, AUTH_MODE_LABELS.INHERIT, BEARER_AUTH.fields);
      await expect(locators.auth.inheritedSource('Collection')).toBeVisible();
    });

    await test.step('opencollection.yml has no authPlacement line', async () => {
      const yml = fs.readFileSync(path.join(importDir, collectionName, 'opencollection.yml'), 'utf8');
      expect(yml).not.toMatch(/authPlacement/);
    });
  });

  test('TC-8577: Verify the folder and requests inherit the collection API Key when Inherit authentication from collection folder is on during import', { tag: '@sanity' }, async ({ page, createTmpDir }) => {
    const locators = buildCommonLocators(page);
    const collectionName = 'Global API Key API';
    const globalApiKeyOpenApiFile = path.resolve(__dirname, 'fixtures', 'openapi-global-api-key.yml');

    await importCollection(page, globalApiKeyOpenApiFile, await createTmpDir('global-apikey-import-on'), {
      expectedCollectionName: collectionName,
      authPlacement: 'collection'
    });

    await test.step('Collection auth is API Key', async () => {
      await openCollectionSettings(page, collectionName);
      await selectCollectionPaneTab(page, 'auth');
      await expectAuthState(page, API_KEY_AUTH.mode, API_KEY_AUTH.fields);
    });

    await test.step('Folder inherits collection API Key', async () => {
      await openfolder(page, collectionName, 'Pets');
      await selectfolderPaneTab(page, 'auth');
      await expectAuthState(page, AUTH_MODE_LABELS.INHERIT, API_KEY_AUTH.fields);
      await expect(locators.auth.inheritedSource('Collection')).toBeVisible();
      await expect(locators.auth.inheritedMode()).toHaveText(API_KEY_AUTH.mode);
    });

    await test.step('Request inherits collection API Key', async () => {
      await openInheritedAuth(page, collectionName, 'List pets', API_KEY_AUTH.mode, 'Pets');
      await expectAuthState(page, AUTH_MODE_LABELS.INHERIT, API_KEY_AUTH.fields);
      await expect(locators.auth.inheritedSource('Collection')).toBeVisible();
    });
  });

  test('TC-8578: Verify requests with mixed auth inherit collection-level Bearer auth when Inherit authentication from collection folder is on during import', { tag: '@sanity' }, async ({ page, createTmpDir }) => {
    const locators = buildCommonLocators(page);
    const collectionName = 'Mixed auth';
    const mixedBearerOpenApiFile = path.resolve(__dirname, 'fixtures', 'openapi-global-bearer-mixed-request-auth.yml');

    await importCollection(page, mixedBearerOpenApiFile, await createTmpDir('mixed-bearer-import-on'), {
      expectedCollectionName: collectionName,
      authPlacement: 'collection'
    });

    await test.step('Collection auth is Bearer Token', async () => {
      await openCollectionSettings(page, collectionName);
      await selectCollectionPaneTab(page, 'auth');
      await expectAuthState(page, BEARER_AUTH.mode, BEARER_AUTH.fields);
    });

    await test.step('Items Folder inherits collection Bearer Token', async () => {
      await openfolder(page, collectionName, 'items');
      await selectfolderPaneTab(page, 'auth');
      await expectAuthState(page, AUTH_MODE_LABELS.INHERIT, BEARER_AUTH.fields);
      await expect(locators.auth.inheritedSource('Collection')).toBeVisible();
      await expect(locators.auth.inheritedMode()).toHaveText(BEARER_AUTH.mode);
    });

    await test.step('Items Request inherits collection Bearer Token', async () => {
      await openInheritedAuth(page, collectionName, 'List items', BEARER_AUTH.mode, 'items');
      await expectAuthState(page, AUTH_MODE_LABELS.INHERIT, BEARER_AUTH.fields);
      await expect(locators.auth.inheritedSource('Collection')).toBeVisible();
    });

    await test.step('Admin folder inherits collection Bearer Token', async () => {
      await openfolder(page, collectionName, 'Admin');
      await selectfolderPaneTab(page, 'auth');
      await expectAuthState(page, AUTH_MODE_LABELS.INHERIT, BEARER_AUTH.fields);
      await expect(locators.auth.inheritedSource('Collection')).toBeVisible();
      await expect(locators.auth.inheritedMode()).toHaveText(BEARER_AUTH.mode);
    });

    await test.step('Admin Request keeps its own Basic Auth', async () => {
      await expandFolder(page, 'Admin');
      await openRequest(page, collectionName, 'Admin status');
      await selectRequestPaneTab(page, 'Auth');
      await expectAuthState(page, BASIC_AUTH.mode, BASIC_AUTH.fields);
    });

    await test.step('Public folder inherits collection Bearer Token', async () => {
      await openfolder(page, collectionName, 'Public');
      await selectfolderPaneTab(page, 'auth');
      await expectAuthState(page, AUTH_MODE_LABELS.INHERIT, BEARER_AUTH.fields);
      await expect(locators.auth.inheritedSource('Collection')).toBeVisible();
      await expect(locators.auth.inheritedMode()).toHaveText(BEARER_AUTH.mode);
    });

    await test.step('Public Request keeps No Auth', async () => {
      await expandFolder(page, 'Public');
      await openRequest(page, collectionName, 'Public health');
      await selectRequestPaneTab(page, 'Auth');
      await expectAuthState(page, NO_AUTH.mode);
    });
  });

  test('TC-8579: Verify mixed request auth is retained when collection auth is not configured and Inherit authentication from collection folder is on during import', { tag: '@sanity' }, async ({ page, createTmpDir }) => {
    const locators = buildCommonLocators(page);
    const collectionName = 'Split schemes';
    const splitSchemesOpenApiFile = path.resolve(__dirname, 'fixtures', 'openapi-no-global-auth-mixed-request-auth.yml');

    await importCollection(page, splitSchemesOpenApiFile, await createTmpDir('split-schemes-import-on'), {
      expectedCollectionName: collectionName,
      authPlacement: 'collection'
    });

    await test.step('Collection auth is No Auth', async () => {
      await openCollectionSettings(page, collectionName);
      await selectCollectionPaneTab(page, 'auth');
      await expectAuthState(page, NO_AUTH.mode);
    });

    await test.step('Items folder inherits collection No Auth', async () => {
      await openfolder(page, collectionName, 'Items');
      await selectfolderPaneTab(page, 'auth');
      await expectAuthState(page, AUTH_MODE_LABELS.INHERIT);
      await expect(locators.auth.inheritedSource('Collection')).toBeVisible();
      await expect(locators.auth.inheritedMode()).toHaveText(NO_AUTH.mode);
    });

    await test.step('Items request keeps its own Bearer Token', async () => {
      await expandFolder(page, 'Items');
      await openRequest(page, collectionName, 'List items');
      await selectRequestPaneTab(page, 'Auth');
      await expectAuthState(page, BEARER_AUTH.mode, BEARER_AUTH.fields);
    });

    await test.step('Admin folder inherits collection No Auth', async () => {
      await openfolder(page, collectionName, 'Admin');
      await selectfolderPaneTab(page, 'auth');
      await expectAuthState(page, AUTH_MODE_LABELS.INHERIT);
      await expect(locators.auth.inheritedSource('Collection')).toBeVisible();
      await expect(locators.auth.inheritedMode()).toHaveText(NO_AUTH.mode);
    });

    await test.step('Admin request keeps its own Basic Auth', async () => {
      await expandFolder(page, 'Admin');
      await openRequest(page, collectionName, 'Admin status');
      await selectRequestPaneTab(page, 'Auth');
      await expectAuthState(page, BASIC_AUTH.mode, BASIC_AUTH.fields);
    });

    await test.step('Public folder inherits collection No Auth', async () => {
      await openfolder(page, collectionName, 'Public');
      await selectfolderPaneTab(page, 'auth');
      await expectAuthState(page, AUTH_MODE_LABELS.INHERIT);
      await expect(locators.auth.inheritedSource('Collection')).toBeVisible();
      await expect(locators.auth.inheritedMode()).toHaveText(NO_AUTH.mode);
    });

    await test.step('Public request keeps No Auth', async () => {
      await expandFolder(page, 'Public');
      await openRequest(page, collectionName, 'Public health');
      await selectRequestPaneTab(page, 'Auth');
      await expectAuthState(page, NO_AUTH.mode);
    });
  });

  test('TC-8594: Verify the folder and requests inherit the collection bearer token when Inherit authentication from collection folder is on and check for spec updates is on during import', { tag: '@sanity' }, async ({ page, createTmpDir }) => {
    const locators = buildCommonLocators(page);
    const collectionName = 'Global Bearer API';
    const globalBearerOpenApiFile = path.resolve(__dirname, 'fixtures', 'openapi-global-bearer.yml');
    const importDir = await createTmpDir('collection-folder-auth-check-for-spec-on');

    await importCollection(page, globalBearerOpenApiFile, importDir, {
      expectedCollectionName: collectionName,
      authPlacement: 'collection',
      checkForSpecUpdates: true
    });

    await test.step('Collection auth is Bearer Token', async () => {
      await openCollectionSettings(page, collectionName);
      await selectCollectionPaneTab(page, 'auth');
      await expectAuthState(page, BEARER_AUTH.mode, BEARER_AUTH.fields);
    });

    await test.step('Folder inherits collection Bearer Token', async () => {
      await openfolder(page, collectionName, 'Pets');
      await selectfolderPaneTab(page, 'auth');
      await expectAuthState(page, AUTH_MODE_LABELS.INHERIT, BEARER_AUTH.fields);
      await expect(locators.auth.inheritedSource('Collection')).toBeVisible();
      await expect(locators.auth.inheritedMode()).toHaveText(BEARER_AUTH.mode);
    });

    await test.step('Request inherits collection Bearer Token', async () => {
      await openInheritedAuth(page, collectionName, 'List pets', BEARER_AUTH.mode, 'Pets');
      await expectAuthState(page, AUTH_MODE_LABELS.INHERIT, BEARER_AUTH.fields);
      await expect(locators.auth.inheritedSource('Collection')).toBeVisible();
    });

    await test.step('opencollection.yml has authPlacement line', async () => {
      const yml = fs.readFileSync(path.join(importDir, collectionName, 'opencollection.yml'), 'utf8');
      expect(yml).toMatch(/authPlacement/);
    });
  });
});
