import * as fs from 'fs';
import * as path from 'path';
import jsyaml from 'js-yaml';
import { test, expect } from '../../../playwright';
import {
  buildCommonLocators,
  closeAllCollections,
  dismissModalIfOpen,
  expandCollection,
  importCollection,
  openBulkImportModal
} from '../../../pages';
import {
  checkForUpdates,
  openConnectedOpenApiSyncTab
} from '../../../pages/openapi-sync';
import { expectSyncedWithSpec, readOpenApiSyncConfig } from '../../../utils';

const fixture = (name: string) => path.resolve(__dirname, 'fixtures', name);
const allFieldsSpec = fixture('all-fields.openapi.yml');
const missingFieldsSpec = fixture('missing-fields.openapi.yml');
const nameCleanupSpec = fixture('name-cleanup.openapi.yml');

const allFieldsCollection = 'All Fields API';
const missingFieldsCollection = 'Missing Fields API';
const nameCleanupCollection = 'Name cleanup';

const longSummaryName = 'List every active user in the account together with profile status role last login billing plan';

const extraUsersPath = {
  '/users/extra': {
    get: {
      summary: 'Extra users',
      operationId: 'listExtraUsers',
      description: 'Returns extra users.',
      responses: {
        200: { description: 'OK' }
      }
    }
  }
};

test.describe('OpenAPI Naming requests: cleanup, persist, sync, bulk', () => {
  test.afterEach(async ({ page }) => {
    await dismissModalIfOpen(page);
    await closeAllCollections(page);
  });

  test(
    'TC-8611: Verify request names are cleaned up',
    { tag: '@sanity' },
    async ({ page, createTmpDir }) => {
      const { sidebar } = buildCommonLocators(page);

      await importCollection(page, nameCleanupSpec, await createTmpDir('openapi-naming-cleanup-summary'), {
        expectedCollectionName: nameCleanupCollection,
        requestNameSource: 'summary'
      });
      await expandCollection(page, nameCleanupCollection);

      await test.step('Verify shortened long name, markdown handling, blank fallback, and distinct Same name requests', async () => {
        await expect(sidebar.itemsIn(nameCleanupCollection, '**Bold** list of _users_')).toBeVisible();
        await expect(sidebar.itemsIn(nameCleanupCollection, 'Bold list of users')).toBeVisible();
        await expect(sidebar.itemsIn(nameCleanupCollection, longSummaryName)).toBeVisible();
        await expect(sidebar.itemsIn(nameCleanupCollection, 'blankSummary')).toBeVisible();
        await expect(sidebar.itemsIn(nameCleanupCollection, 'Same name')).toHaveCount(2);
      });

      await closeAllCollections(page);

      await importCollection(page, nameCleanupSpec, await createTmpDir('openapi-naming-cleanup-description'), {
        expectedCollectionName: nameCleanupCollection,
        requestNameSource: 'description'
      });
      await expandCollection(page, nameCleanupCollection);

      await test.step('Verify first sentence, first line, and de-duplicated short descriptions', async () => {
        await expect(sidebar.itemsIn(nameCleanupCollection, 'First sentence is the name')).toBeVisible();
        await expect(sidebar.itemsIn(nameCleanupCollection, 'First line of the description')).toBeVisible();
        await expect(sidebar.itemsIn(nameCleanupCollection, 'Short description')).toHaveCount(2);
      });
    }
  );

  test(
    'TC-8613: Verify the naming choice is saved',
    { tag: '@sanity' },
    async ({ page, createTmpDir }) => {
      const { openApi } = buildCommonLocators(page);
      const summaryDir = await createTmpDir('openapi-naming-save-summary');

      const summaryCollectionDir = path.join(summaryDir, allFieldsCollection);

      await importCollection(page, allFieldsSpec, summaryDir, {
        expectedCollectionName: allFieldsCollection,
        requestNameSource: 'summary',
        checkForSpecUpdates: true
      });

      await test.step('Verify Summary is written to opencollection.yml', async () => {
        expectSyncedWithSpec(summaryCollectionDir, readOpenApiSyncConfig(summaryCollectionDir), allFieldsSpec, {
          requestNameSource: 'summary'
        });
      });

      await openConnectedOpenApiSyncTab(page, allFieldsCollection);

      await test.step('Show the Request Naming tooltip', async () => {
        await openApi.sync.requestNamingLabelHelp().hover();
      });

      await test.step('Verify Overview shows Request Naming Summary and its tooltip', async () => {
        await expect(openApi.sync.specDetail('request-naming')).toHaveText('Summary');
        await expect(openApi.sync.requestNamingTooltip()).toBeVisible();
      });

      await closeAllCollections(page);

      const operationDir = await createTmpDir('openapi-naming-save-operation-id');

      await importCollection(page, allFieldsSpec, operationDir, {
        expectedCollectionName: allFieldsCollection,
        requestNameSource: 'operationId',
        checkForSpecUpdates: true
      });

      await test.step('Verify operationId is written to opencollection.yml', async () => {
        const collectionDir = path.join(operationDir, allFieldsCollection);
        expectSyncedWithSpec(collectionDir, readOpenApiSyncConfig(collectionDir), allFieldsSpec, {
          requestNameSource: 'operationId'
        });
      });

      await openConnectedOpenApiSyncTab(page, allFieldsCollection);

      await test.step('Verify Overview shows Request Naming OperationId', async () => {
        await expect(openApi.sync.specDetail('request-naming')).toHaveText('OperationId');
      });
    }
  );

  test(
    'TC-8614: Verify a later sync keeps the naming choice',
    { tag: '@sanity' },
    async ({ page, createTmpDir }) => {
      const { sidebar, openApi } = buildCommonLocators(page);
      const specDir = await createTmpDir('openapi-naming-sync-spec');
      const specFile = path.join(specDir, 'all-fields.openapi.yml');
      fs.copyFileSync(allFieldsSpec, specFile);
      const importDir = await createTmpDir('openapi-naming-sync-collection');
      const collectionDir = path.join(importDir, allFieldsCollection);

      await importCollection(page, specFile, importDir, {
        expectedCollectionName: allFieldsCollection,
        requestNameSource: 'operationId',
        checkForSpecUpdates: true
      });

      await test.step('Add GET /users/extra to the linked spec', async () => {
        const spec = jsyaml.load(fs.readFileSync(specFile, 'utf8')) as {
          paths: Record<string, unknown>;
        };
        Object.assign(spec.paths, extraUsersPath);
        fs.writeFileSync(specFile, jsyaml.dump(spec));
      });

      await openConnectedOpenApiSyncTab(page, allFieldsCollection);
      await checkForUpdates(page);

      await test.step('Open Spec Updates', async () => {
        await openApi.sync.specUpdatesTab().click();
      });

      await test.step('Verify the new endpoint is listed', async () => {
        await expect(openApi.sync.endpointRow('GET:/users/extra')).toBeVisible();
      });

      await test.step('Sync the collection', async () => {
        await openApi.sync.applyButton().click();
        await openApi.sync.confirmSyncButton().click();
        await expect(openApi.sync.endpointRow('GET:/users/extra')).toHaveCount(0, { timeout: 15000 });
      });

      await expandCollection(page, allFieldsCollection);

      await test.step('Verify the new request uses operationId and existing names stay', async () => {
        await expect(sidebar.itemsIn(allFieldsCollection, 'listExtraUsers')).toBeVisible();
        for (const name of ['listUsers', 'createUser', 'getUser']) {
          await expect(sidebar.itemsIn(allFieldsCollection, name)).toBeVisible();
        }
        expectSyncedWithSpec(collectionDir, readOpenApiSyncConfig(collectionDir), specFile, {
          requestNameSource: 'operationId'
        });
      });
    }
  );

  test(
    'TC-8615: Verify bulk import uses one naming choice',
    { tag: '@sanity' },
    async ({ page, createTmpDir }) => {
      const { import: importLocators, sidebar } = buildCommonLocators(page);
      const importDir = await createTmpDir('openapi-naming-bulk');

      await openBulkImportModal(page, [allFieldsSpec, missingFieldsSpec]);

      await test.step('Choose operationId naming and import both specs', async () => {
        await importLocators.bulkOpenApiConfigurationToggle().click();
        await importLocators.requestNameSourceDropdown().click();
        await importLocators.requestNameSourceOption('operationId').click();
        await importLocators.bulkLocationInput().fill(importDir);
        await importLocators.bulkSubmitButton().click();
      });

      await test.step('Verify both collections are imported', async () => {
        await expect(sidebar.collection(allFieldsCollection)).toBeVisible();
        await expect(sidebar.collection(missingFieldsCollection)).toBeVisible();
      });

      await test.step('Close the bulk import summary', async () => {
        await expect(importLocators.bulkSubmitButton()).toHaveText('Close');
        await importLocators.bulkSubmitButton().click();
      });

      await test.step('Verify the bulk import modal is closed', async () => {
        await expect(importLocators.bulkModal()).toBeHidden();
      });

      await expandCollection(page, allFieldsCollection);
      await test.step('Verify All Fields requests use operationId', async () => {
        for (const name of ['listUsers', 'createUser', 'getUser']) {
          await expect(sidebar.itemsIn(allFieldsCollection, name)).toBeVisible();
        }
      });

      await expandCollection(page, missingFieldsCollection);
      await test.step('Verify Missing Fields requests use the same naming choice with fallbacks', async () => {
        for (const name of ['onlyOperationId', 'Only a description here', 'Only a summary']) {
          await expect(sidebar.itemsIn(missingFieldsCollection, name)).toBeVisible();
        }
        await expect(sidebar.itemsIn(missingFieldsCollection, '/nothing')).toHaveCount(2);
      });
    }
  );

  test(
    'TC-8616: Verify naming is not saved when spec updates are off',
    { tag: '@sanity' },
    async ({ page, createTmpDir }) => {
      const { sidebar } = buildCommonLocators(page);
      const importDir = await createTmpDir('openapi-naming-no-sync');

      await importCollection(page, allFieldsSpec, importDir, {
        expectedCollectionName: allFieldsCollection,
        requestNameSource: 'operationId'
      });
      await expandCollection(page, allFieldsCollection);

      await test.step('Verify requests still use operationId when Spec Updates is off', async () => {
        for (const name of ['listUsers', 'createUser', 'getUser']) {
          await expect(sidebar.itemsIn(allFieldsCollection, name)).toBeVisible();
        }
      });

      await test.step('Verify openapi sync config is absent from opencollection.yml', async () => {
        expect(readOpenApiSyncConfig(path.join(importDir, allFieldsCollection))).toBeUndefined();
      });
    }
  );
});
