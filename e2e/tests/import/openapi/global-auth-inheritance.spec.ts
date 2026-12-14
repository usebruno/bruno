import { test, expect, Page } from '../../../playwright';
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

const FOLDER_NAME = 'Pets';
const REQUESTS = ['List pets', 'Get pet'];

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

type AuthCheck = typeof BEARER_AUTH | typeof API_KEY_AUTH;

const expectAuthFields = async (page: Page, fields: AuthCheck['fields']) => {
  for (const field of fields) {
    await expect.poll(() => readField(page, field.label)).toBe(field.value);
  }
};

const expectInheritedAuth = async (page: Page, locators: Locators, auth: AuthCheck) => {
  await expect(locators.auth.modeSelector()).toContainText(AUTH_MODE_LABELS.INHERIT);
  await expect(locators.auth.inheritedSource('Collection')).toBeVisible();
  await expect(locators.auth.inheritedMode()).toHaveText(auth.mode);
  await expectAuthFields(page, auth.fields);
};

const expectCollectionAuth = async (page: Page, locators: Locators, collectionName: string, auth: AuthCheck) => {
  await openCollectionSettings(page, collectionName);
  await locators.paneTabs.collectionSettingsTab('auth').click();
  await expect(locators.auth.modeSelector()).toContainText(auth.mode);
  await expectAuthFields(page, auth.fields);
};

const expectFolderInheritsAuth = async (page: Page, locators: Locators, collectionName: string, auth: AuthCheck) => {
  // "Pets" is a substring of "List pets", so match the folder row by its exact name.
  await locators.sidebar.itemRowIn(collectionName, FOLDER_NAME).click();
  await selectfolderPaneTab(page, 'auth');
  await expectInheritedAuth(page, locators, auth);
};

const expectRequestsInheritAuth = async (page: Page, locators: Locators, collectionName: string, auth: AuthCheck) => {
  await expandFolder(page, FOLDER_NAME);
  for (const requestName of REQUESTS) {
    await openRequest(page, collectionName, requestName);
    await selectRequestPaneTab(page, 'Auth');
    await expectInheritedAuth(page, locators, auth);
  }
};

test.describe('Import OpenAPI global auth', () => {
  test.afterEach(async ({ page }) => {
    await closeAllCollections(page);
  });

  test('TC-8575: Verify the folder and requests inherit the collection bearer token when Inherit authentication from collection folder is off', { tag: '@sanity' }, async ({ page, createTmpDir }) => {
    const locators = buildCommonLocators(page);
    const collectionName = 'Global Bearer API';
    const globalBearerOpenApiFile = path.resolve(__dirname, 'fixtures', 'global-bearer.openapi.yml');

    await importCollection(page, globalBearerOpenApiFile, await createTmpDir('global-bearer-import-off'), {
      expectedCollectionName: collectionName,
      authPlacement: 'request'
    });

    await expectCollectionAuth(page, locators, collectionName, BEARER_AUTH);
    await expectFolderInheritsAuth(page, locators, collectionName, BEARER_AUTH);
    await expectRequestsInheritAuth(page, locators, collectionName, BEARER_AUTH);
  });

  test('TC-8576: Verify the folder and requests inherit the collection bearer token when Inherit authentication from collection folder is on', { tag: '@sanity' }, async ({ page, createTmpDir }) => {
    const locators = buildCommonLocators(page);
    const collectionName = 'Global Bearer API';
    const globalBearerOpenApiFile = path.resolve(__dirname, 'fixtures', 'global-bearer.openapi.yml');

    await importCollection(page, globalBearerOpenApiFile, await createTmpDir('global-bearer-import-on'), {
      expectedCollectionName: collectionName,
      authPlacement: 'collection'
    });

    await expectCollectionAuth(page, locators, collectionName, BEARER_AUTH);
    await expectFolderInheritsAuth(page, locators, collectionName, BEARER_AUTH);
    await expectRequestsInheritAuth(page, locators, collectionName, BEARER_AUTH);
  });

  test('TC-8577: Verify requests inherit the global API Key when Inherit authentication from collection folder is on', { tag: '@sanity' }, async ({ page, createTmpDir }) => {
    const locators = buildCommonLocators(page);
    const collectionName = 'Global API Key API';
    const globalApiKeyOpenApiFile = path.resolve(__dirname, 'fixtures', 'global-apikey.openapi.yml');

    await importCollection(page, globalApiKeyOpenApiFile, await createTmpDir('global-apikey-import-on'), {
      expectedCollectionName: collectionName,
      authPlacement: 'collection'
    });

    await expectCollectionAuth(page, locators, collectionName, API_KEY_AUTH);
    await expectFolderInheritsAuth(page, locators, collectionName, API_KEY_AUTH);
    await expectRequestsInheritAuth(page, locators, collectionName, API_KEY_AUTH);
  });
});
