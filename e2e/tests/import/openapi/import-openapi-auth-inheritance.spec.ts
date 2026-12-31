import { test, expect } from '../../../playwright';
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
import { expectSyncedWithSpec, readOpenApiSyncConfig } from '../../../utils';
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

const fixture = (name: string) => path.resolve(__dirname, 'fixtures', name);

test.describe('Import OpenAPI with auth inheritance', () => {
  test.describe.configure({ timeout: 90_000 });

  test.afterEach(async ({ page }) => {
    await closeAllCollections(page);
  });

  test('TC-8575: Verify the folder and requests inherit the collection bearer token when Inherit authentication from collection folder is off during import', { tag: '@sanity' }, async ({ page, createTmpDir }) => {
    const locators = buildCommonLocators(page);
    const collectionName = 'Global Bearer API';

    await importCollection(page, fixture('global-bearer-auth.yml'), await createTmpDir('global-bearer-import-off'), {
      expectedCollectionName: collectionName
    });

    await openCollectionSettings(page, collectionName);
    await selectCollectionPaneTab(page, 'auth');
    await expectAuthState(page, BEARER_AUTH.mode, BEARER_AUTH.fields);

    await openfolder(page, collectionName, 'Pets');
    await selectfolderPaneTab(page, 'auth');
    await test.step('verify inherited auth at folder level', async () => {
      await expectAuthState(page, AUTH_MODE_LABELS.INHERIT, BEARER_AUTH.fields);
      await expect(locators.auth.inheritedSource('Collection')).toBeVisible();
      await expect(locators.auth.inheritedMode()).toHaveText(BEARER_AUTH.mode);
    });

    await test.step('verify inherited auth at request level', async () => {
      await openInheritedAuth(page, collectionName, 'List pets', BEARER_AUTH.mode, 'Pets');
      await expectAuthState(page, AUTH_MODE_LABELS.INHERIT, BEARER_AUTH.fields);
      await expect(locators.auth.inheritedSource('Collection')).toBeVisible();
    });
  });

  test('TC-8576: Verify the folder and requests inherit the collection bearer token when Inherit authentication from collection folder is on and check for spec updates is off during import', { tag: '@sanity' }, async ({ page, createTmpDir }) => {
    const locators = buildCommonLocators(page);
    const collectionName = 'Global Bearer API';
    const importDir = await createTmpDir('global-bearer-import-on');

    await importCollection(page, fixture('global-bearer-auth.yml'), importDir, {
      expectedCollectionName: collectionName,
      authPlacement: 'collection'
    });

    await openCollectionSettings(page, collectionName);
    await selectCollectionPaneTab(page, 'auth');
    await expectAuthState(page, BEARER_AUTH.mode, BEARER_AUTH.fields);

    await openfolder(page, collectionName, 'Pets');
    await selectfolderPaneTab(page, 'auth');
    await test.step('verify inherited auth at folder level', async () => {
      await expectAuthState(page, AUTH_MODE_LABELS.INHERIT, BEARER_AUTH.fields);
      await expect(locators.auth.inheritedSource('Collection')).toBeVisible();
      await expect(locators.auth.inheritedMode()).toHaveText(BEARER_AUTH.mode);
    });

    await test.step('verify inherited auth at request level', async () => {
      await openInheritedAuth(page, collectionName, 'List pets', BEARER_AUTH.mode, 'Pets');
      await expectAuthState(page, AUTH_MODE_LABELS.INHERIT, BEARER_AUTH.fields);
      await expect(locators.auth.inheritedSource('Collection')).toBeVisible();
    });

    await test.step('verify openAPI spec is not synced', async () => {
      const collectionDir = path.join(importDir, collectionName);
      expect(readOpenApiSyncConfig(collectionDir)).toBeUndefined();
    });
  });

  test('TC-8577: Verify the folder and requests inherit the collection API Key when Inherit authentication from collection folder is on during import', { tag: '@sanity' }, async ({ page, createTmpDir }) => {
    const locators = buildCommonLocators(page);
    const collectionName = 'Global API Key API';

    await importCollection(page, fixture('global-api-key-auth.yml'), await createTmpDir('global-apikey-import-on'), {
      expectedCollectionName: collectionName,
      authPlacement: 'collection'
    });

    await openCollectionSettings(page, collectionName);
    await selectCollectionPaneTab(page, 'auth');
    await expectAuthState(page, API_KEY_AUTH.mode, API_KEY_AUTH.fields);

    await openfolder(page, collectionName, 'Pets');
    await selectfolderPaneTab(page, 'auth');
    await test.step('verify inherited auth at folder level', async () => {
      await expectAuthState(page, AUTH_MODE_LABELS.INHERIT, API_KEY_AUTH.fields);
      await expect(locators.auth.inheritedSource('Collection')).toBeVisible();
      await expect(locators.auth.inheritedMode()).toHaveText(API_KEY_AUTH.mode);
    });

    await test.step('verify inherited auth at request level', async () => {
      await openInheritedAuth(page, collectionName, 'List pets', API_KEY_AUTH.mode, 'Pets');
      await expectAuthState(page, AUTH_MODE_LABELS.INHERIT, API_KEY_AUTH.fields);
      await expect(locators.auth.inheritedSource('Collection')).toBeVisible();
    });
  });

  test('TC-8578: Verify requests with mixed auth inherit collection-level Bearer auth when Inherit authentication from collection folder is on during import', { tag: '@sanity' }, async ({ page, createTmpDir }) => {
    const locators = buildCommonLocators(page);
    const collectionName = 'Mixed auth';

    await importCollection(page, fixture('global-bearer-mixed-request-auth.yml'), await createTmpDir('mixed-bearer-import-on'), {
      expectedCollectionName: collectionName,
      authPlacement: 'collection'
    });

    await openCollectionSettings(page, collectionName);
    await selectCollectionPaneTab(page, 'auth');
    await expectAuthState(page, BEARER_AUTH.mode, BEARER_AUTH.fields);

    await openfolder(page, collectionName, 'items');
    await selectfolderPaneTab(page, 'auth');

    await test.step('verify inherited auth at folder-items level', async () => {
      await expectAuthState(page, AUTH_MODE_LABELS.INHERIT, BEARER_AUTH.fields);
      await expect(locators.auth.inheritedSource('Collection')).toBeVisible();
      await expect(locators.auth.inheritedMode()).toHaveText(BEARER_AUTH.mode);
    });

    await test.step('verify inherited auth at folder-items request level', async () => {
      await openInheritedAuth(page, collectionName, 'List items', BEARER_AUTH.mode, 'items');
      await expectAuthState(page, AUTH_MODE_LABELS.INHERIT, BEARER_AUTH.fields);
      await expect(locators.auth.inheritedSource('Collection')).toBeVisible();
    });

    await openfolder(page, collectionName, 'Admin');
    await selectfolderPaneTab(page, 'auth');
    await test.step('verify inherited auth at folder-admin level', async () => {
      await expectAuthState(page, AUTH_MODE_LABELS.INHERIT, BEARER_AUTH.fields);
      await expect(locators.auth.inheritedSource('Collection')).toBeVisible();
      await expect(locators.auth.inheritedMode()).toHaveText(BEARER_AUTH.mode);
    });

    await expandFolder(page, 'Admin');
    await openRequest(page, collectionName, 'Admin status');
    await test.step('verify auth at folder-admin request level', async () => {
      await selectRequestPaneTab(page, 'Auth');
      await expectAuthState(page, BASIC_AUTH.mode, BASIC_AUTH.fields);
    });

    await openfolder(page, collectionName, 'Public');
    await selectfolderPaneTab(page, 'auth');
    await test.step('verify inherited auth at folder-public level', async () => {
      await expectAuthState(page, AUTH_MODE_LABELS.INHERIT, BEARER_AUTH.fields);
      await expect(locators.auth.inheritedSource('Collection')).toBeVisible();
      await expect(locators.auth.inheritedMode()).toHaveText(BEARER_AUTH.mode);
    });

    await expandFolder(page, 'Public');
    await openRequest(page, collectionName, 'Public health');
    await test.step('verify auth at folder-public request level', async () => {
      await selectRequestPaneTab(page, 'Auth');
      await expectAuthState(page, NO_AUTH.mode);
    });
  });

  test('TC-8579: Verify mixed request auth is retained when collection auth is not configured and Inherit authentication from collection folder is on during import', { tag: '@sanity' }, async ({ page, createTmpDir }) => {
    const locators = buildCommonLocators(page);
    const collectionName = 'Split schemes';

    await importCollection(page, fixture('no-global-auth-mixed-request-auth.yml'), await createTmpDir('split-schemes-import-on'), {
      expectedCollectionName: collectionName,
      authPlacement: 'collection'
    });

    await openCollectionSettings(page, collectionName);
    await selectCollectionPaneTab(page, 'auth');
    await expectAuthState(page, NO_AUTH.mode);

    await openfolder(page, collectionName, 'Items');
    await selectfolderPaneTab(page, 'auth');
    await test.step('verify auth at folder-admin level', async () => {
      await expectAuthState(page, AUTH_MODE_LABELS.INHERIT);
      `   await expect(locators.auth.inheritedSource('Collection')).toBeVisible();
      await expect(locators.auth.inheritedMode()).toHaveText(NO_AUTH.mode);`;
    });

    await expandFolder(page, 'Items');
    await openRequest(page, collectionName, 'List items');
    await test.step('verify auth at folder-items request level', async () => {
      await selectRequestPaneTab(page, 'Auth');
      await expectAuthState(page, BEARER_AUTH.mode, BEARER_AUTH.fields);
    });

    await openfolder(page, collectionName, 'Admin');
    await selectfolderPaneTab(page, 'auth');
    await test.step('verify inherited auth at folder-admin level', async () => {
      await expectAuthState(page, AUTH_MODE_LABELS.INHERIT);
      await expect(locators.auth.inheritedSource('Collection')).toBeVisible();
      await expect(locators.auth.inheritedMode()).toHaveText(NO_AUTH.mode);
    });

    await expandFolder(page, 'Admin');
    await openRequest(page, collectionName, 'Admin status');
    await test.step('verify auth at folder-admin request level', async () => {
      await selectRequestPaneTab(page, 'Auth');
      await expectAuthState(page, BASIC_AUTH.mode, BASIC_AUTH.fields);
    });

    await openfolder(page, collectionName, 'Public');
    await selectfolderPaneTab(page, 'auth');
    await test.step('verify inherited auth at folder-public level', async () => {
      await expectAuthState(page, AUTH_MODE_LABELS.INHERIT);
      await expect(locators.auth.inheritedSource('Collection')).toBeVisible();
      await expect(locators.auth.inheritedMode()).toHaveText(NO_AUTH.mode);
    });

    await expandFolder(page, 'Public');
    await openRequest(page, collectionName, 'Public health');
    await test.step('verify auth at folder-public request level', async () => {
      await selectRequestPaneTab(page, 'Auth');
      await expectAuthState(page, NO_AUTH.mode);
    });
  });

  test('TC-8594: Verify the folder and requests inherit the collection bearer token when Inherit authentication from collection folder is on and check for spec updates is on during import', { tag: '@sanity' }, async ({ page, createTmpDir }) => {
    const locators = buildCommonLocators(page);
    const collectionName = 'Global Bearer API';
    const specFile = fixture('global-bearer-auth.yml');
    const importDir = await createTmpDir('collection-folder-auth-check-for-spec-on');

    await importCollection(page, specFile, importDir, {
      expectedCollectionName: collectionName,
      authPlacement: 'collection',
      checkForSpecUpdates: true
    });

    await openCollectionSettings(page, collectionName);
    await selectCollectionPaneTab(page, 'auth');
    await expectAuthState(page, BEARER_AUTH.mode, BEARER_AUTH.fields);

    await openfolder(page, collectionName, 'Pets');
    await selectfolderPaneTab(page, 'auth');

    await test.step('verify inherited auth at folder level', async () => {
      await expectAuthState(page, AUTH_MODE_LABELS.INHERIT, BEARER_AUTH.fields);
      await expect(locators.auth.inheritedSource('Collection')).toBeVisible();
      await expect(locators.auth.inheritedMode()).toHaveText(BEARER_AUTH.mode);
    });

    await test.step('verify inherited auth at request level', async () => {
      await openInheritedAuth(page, collectionName, 'List pets', BEARER_AUTH.mode, 'Pets');
      await expectAuthState(page, AUTH_MODE_LABELS.INHERIT, BEARER_AUTH.fields);
      await expect(locators.auth.inheritedSource('Collection')).toBeVisible();
    });

    await test.step('verify openAPI spec is synced', async () => {
      const collectionDir = path.join(importDir, collectionName);
      expectSyncedWithSpec(collectionDir, readOpenApiSyncConfig(collectionDir), specFile, { authPlacement: 'collection' });
    });
  });
});
