import { test, expect, Page } from '../../../playwright';
import * as fs from 'fs';
import * as path from 'path';
import {
  buildCommonLocators,
  closeAllCollections,
  expandFolder,
  importCollection,
  openCollectionSettings,
  openRequest,
  readField,
  selectfolderPaneTab,
  selectRequestPaneTab
} from '../../../pages';
import { AUTH_MODE_LABELS } from '../../../constants';

type Locators = ReturnType<typeof buildCommonLocators>;

const BEARER_AUTH = {
  mode: AUTH_MODE_LABELS.BEARER,
  fields: [{ label: 'Token', value: '{{token}}' }]
};

const API_KEY_AUTH = {
  mode: AUTH_MODE_LABELS.APIKEY,
  fields: [
    { label: 'Key', value: 'X-API-Key' },
    { label: 'Value', value: '{{apiKey}}' }
  ]
};

const BASIC_AUTH = {
  mode: AUTH_MODE_LABELS.BASIC,
  fields: [
    { label: 'Username', value: '{{username}}' },
    { label: 'Password', value: '{{password}}' }
  ]
};

const NO_AUTH = {
  mode: AUTH_MODE_LABELS.NONE
};

type AuthCheck = typeof BEARER_AUTH | typeof API_KEY_AUTH | typeof BASIC_AUTH | typeof NO_AUTH;

const verifyAuthFields = async (page: Page, fields: { label: string; value: string }[]) => {
  for (const field of fields) {
    await expect.poll(() => readField(page, field.label)).toBe(field.value);
  }
};

const verifyInheritedAuth = async (page: Page, locators: Locators, auth: AuthCheck) => {
  await expect(locators.auth.modeSelector()).toContainText(AUTH_MODE_LABELS.INHERIT);
  await expect(locators.auth.inheritedSource('Collection')).toBeVisible();
  await expect(locators.auth.inheritedMode()).toHaveText(auth.mode);
  if ('fields' in auth) {
    await verifyAuthFields(page, auth.fields);
  }
};

const verifyCollectionOwnAuth = async (page: Page, locators: Locators, collectionName: string, auth: AuthCheck) => {
  await openCollectionSettings(page, collectionName);
  await locators.paneTabs.collectionSettingsTab('auth').click();
  await expect(locators.auth.modeSelector()).toContainText(auth.mode);
  if ('fields' in auth) {
    await verifyAuthFields(page, auth.fields);
  }
};

const verifyFolderOwnAuth = async (
  page: Page,
  locators: Locators,
  collectionName: string,
  auth: AuthCheck,
  folderName: string
) => {
  await locators.sidebar.itemRowIn(collectionName, folderName).click();
  await selectfolderPaneTab(page, 'auth');
  await verifyInheritedAuth(page, locators, auth);
};

const verifyRequestOwnAuth = async (
  page: Page,
  locators: Locators,
  collectionName: string,
  auth: AuthCheck,
  folderName: string,
  requestName: string,
  inherited = false
) => {
  await expandFolder(page, folderName);
  await openRequest(page, collectionName, requestName);
  await selectRequestPaneTab(page, 'Auth');
  if (inherited) {
    await verifyInheritedAuth(page, locators, auth);
    return;
  }
  await expect(locators.auth.modeSelector()).toContainText(auth.mode);
  if ('fields' in auth) {
    await verifyAuthFields(page, auth.fields);
  }
};

test.describe('Import OpenAPI global auth', () => {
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

    await verifyCollectionOwnAuth(page, locators, collectionName, BEARER_AUTH);
    await verifyFolderOwnAuth(page, locators, collectionName, BEARER_AUTH, 'Pets');
    await verifyRequestOwnAuth(page, locators, collectionName, BEARER_AUTH, 'Pets', 'List pets', true);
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

    await verifyCollectionOwnAuth(page, locators, collectionName, BEARER_AUTH);
    await verifyFolderOwnAuth(page, locators, collectionName, BEARER_AUTH, 'Pets');
    await verifyRequestOwnAuth(page, locators, collectionName, BEARER_AUTH, 'Pets', 'List pets', true);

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

    await verifyCollectionOwnAuth(page, locators, collectionName, API_KEY_AUTH);
    await verifyFolderOwnAuth(page, locators, collectionName, API_KEY_AUTH, 'Pets');
    await verifyRequestOwnAuth(page, locators, collectionName, API_KEY_AUTH, 'Pets', 'List pets', true);
  });

  test('TC-8578: Verify requests with mixed auth inherit collection-level Bearer auth when Inherit authentication from collection folder is on during import', { tag: '@sanity' }, async ({ page, createTmpDir }) => {
    const locators = buildCommonLocators(page);
    const collectionName = 'Mixed auth';
    const mixedBearerOpenApiFile = path.resolve(__dirname, 'fixtures', 'openapi-global-bearer-mixed-request-auth.yml');

    await importCollection(page, mixedBearerOpenApiFile, await createTmpDir('mixed-bearer-import-on'), {
      expectedCollectionName: collectionName,
      authPlacement: 'collection'
    });

    await verifyCollectionOwnAuth(page, locators, collectionName, BEARER_AUTH);
    await verifyFolderOwnAuth(page, locators, collectionName, BEARER_AUTH, 'items');
    await verifyRequestOwnAuth(page, locators, collectionName, BEARER_AUTH, 'items', 'List items', true);
    await verifyFolderOwnAuth(page, locators, collectionName, BEARER_AUTH, 'Admin');
    await verifyRequestOwnAuth(page, locators, collectionName, BASIC_AUTH, 'Admin', 'Admin status');
    await verifyFolderOwnAuth(page, locators, collectionName, BEARER_AUTH, 'Public');
    await verifyRequestOwnAuth(page, locators, collectionName, NO_AUTH, 'Public', 'Public health');
  });

  test('TC-8579: Verify mixed request auth is retained when collection auth is not configured and Inherit authentication from collection folder is on during import', { tag: '@sanity' }, async ({ page, createTmpDir }) => {
    const locators = buildCommonLocators(page);
    const collectionName = 'Split schemes';
    const splitSchemesOpenApiFile = path.resolve(__dirname, 'fixtures', 'openapi-no-global-auth-mixed-request-auth.yml');

    await importCollection(page, splitSchemesOpenApiFile, await createTmpDir('split-schemes-import-on'), {
      expectedCollectionName: collectionName,
      authPlacement: 'collection'
    });

    await verifyCollectionOwnAuth(page, locators, collectionName, NO_AUTH);
    await verifyFolderOwnAuth(page, locators, collectionName, NO_AUTH, 'Items');
    await verifyRequestOwnAuth(page, locators, collectionName, BEARER_AUTH, 'Items', 'List items');
    await verifyFolderOwnAuth(page, locators, collectionName, NO_AUTH, 'Admin');
    await verifyRequestOwnAuth(page, locators, collectionName, BASIC_AUTH, 'Admin', 'Admin status');
    await verifyFolderOwnAuth(page, locators, collectionName, NO_AUTH, 'Public');
    await verifyRequestOwnAuth(page, locators, collectionName, NO_AUTH, 'Public', 'Public health');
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

    await verifyCollectionOwnAuth(page, locators, collectionName, BEARER_AUTH);
    await verifyFolderOwnAuth(page, locators, collectionName, BEARER_AUTH, 'Pets');
    await verifyRequestOwnAuth(page, locators, collectionName, BEARER_AUTH, 'Pets', 'List pets', true);

    await test.step('opencollection.yml has authPlacement line', async () => {
      const yml = fs.readFileSync(path.join(importDir, collectionName, 'opencollection.yml'), 'utf8');
      expect(yml).toMatch(/authPlacement/);
    });
  });
});
