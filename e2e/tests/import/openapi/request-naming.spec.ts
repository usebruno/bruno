import { test, expect } from '../../../playwright';
import * as path from 'path';
import {
  buildCommonLocators,
  closeAllCollections,
  dismissModalIfOpen,
  expandCollection,
  importCollection
} from '../../../pages';
import { selectImportFiles } from '../../../pages/open-collection-modal/import-page';
import { expectSyncedWithSpec, readOpenApiSyncConfig } from '../../../utils';

const allFieldsSpec = path.resolve(__dirname, 'fixtures', 'all-fields.openapi.yml');
const missingFieldsSpec = path.resolve(__dirname, 'fixtures', 'missing-fields.openapi.yml');
const syncSpec = path.resolve(__dirname, 'fixtures', 'openapi-request-naming.yaml');

const ALL_FIELDS_COLLECTION = 'All Fields API';
const MISSING_FIELDS_COLLECTION = 'Missing Fields API';
const SYNC_COLLECTION = 'Request Naming API';

const FALLBACK_UNIQUE_NAMES = [
  'onlyOperationId',
  'Only a description here',
  'Only a summary'
] as const;

test.describe('Import OpenAPI with Naming requests', () => {
  test.afterEach(async ({ page }) => {
    await dismissModalIfOpen(page);
    await closeAllCollections(page);
  });

  test(
    'TC-8605: Verify Summary names the requests',
    { tag: '@sanity' },
    async ({ page, createTmpDir }) => {
      const { sidebar } = buildCommonLocators(page);

      await importCollection(page, allFieldsSpec, await createTmpDir('openapi-naming-summary'), {
        expectedCollectionName: ALL_FIELDS_COLLECTION,
        requestNameSource: 'summary'
      });
      await expandCollection(page, ALL_FIELDS_COLLECTION);

      await test.step('Verify requests are named from Summary', async () => {
        for (const name of ['List users', 'Create user', 'Get user']) {
          await expect(sidebar.itemsIn(ALL_FIELDS_COLLECTION, name)).toBeVisible();
        }
      });
    }
  );

  test(
    'TC-8606: Verify Naming requests starts on Summary',
    { tag: '@sanity' },
    async ({ page }) => {
      const { import: importLocators, modal } = buildCommonLocators(page);

      await selectImportFiles(page, [allFieldsSpec]);
      await importLocators.locationModal().waitFor({ state: 'visible' });
      await importLocators.advancedSectionToggle().click();

      await test.step('Verify Naming requests defaults to Summary with description and fallback info', async () => {
        await expect(importLocators.requestNameSourceLabel()).toBeVisible();
        await expect(importLocators.requestNameSourceDropdown()).toHaveText('Summary');
        await expect(importLocators.requestNameSourceDescription()).toHaveText(
          'How requests in the generated collection are named.'
        );

        await importLocators.requestNameSourceInfo().hover();
        await expect(importLocators.requestNameSourceInfoTooltip()).toHaveText(
          'If an operation doesn\'t have the selected option, Bruno tries the others in this order: Summary → OperationId → Description → Path.'
        );
      });

      await test.step('Cancel the location modal', async () => {
        await modal.button('Cancel').click();
      });

      await test.step('Verify the import location modal is closed', async () => {
        await expect(importLocators.locationModal()).toBeHidden();
      });
    }
  );

  test(
    'TC-8607: Verify operationId names the requests',
    { tag: '@sanity' },
    async ({ page, createTmpDir }) => {
      const { sidebar } = buildCommonLocators(page);

      await importCollection(page, allFieldsSpec, await createTmpDir('openapi-naming-operation-id'), {
        expectedCollectionName: ALL_FIELDS_COLLECTION,
        requestNameSource: 'operationId'
      });
      await expandCollection(page, ALL_FIELDS_COLLECTION);

      await test.step('Verify requests are named from operationId', async () => {
        for (const name of ['listUsers', 'createUser', 'getUser']) {
          await expect(sidebar.itemsIn(ALL_FIELDS_COLLECTION, name)).toBeVisible();
        }
      });
    }
  );

  test(
    'TC-8608: Verify Description names the requests',
    { tag: '@sanity' },
    async ({ page, createTmpDir }) => {
      const { sidebar } = buildCommonLocators(page);

      await importCollection(page, allFieldsSpec, await createTmpDir('openapi-naming-description'), {
        expectedCollectionName: ALL_FIELDS_COLLECTION,
        requestNameSource: 'description'
      });
      await expandCollection(page, ALL_FIELDS_COLLECTION);

      await test.step('Verify requests are named from Description', async () => {
        for (const name of ['Returns every user', 'Creates a user', 'Returns one user']) {
          await expect(sidebar.itemsIn(ALL_FIELDS_COLLECTION, name)).toBeVisible();
        }
      });
    }
  );

  test(
    'TC-8609: Verify Path names the requests',
    { tag: '@sanity' },
    async ({ page, createTmpDir }) => {
      const { sidebar } = buildCommonLocators(page);

      await importCollection(page, allFieldsSpec, await createTmpDir('openapi-naming-path'), {
        expectedCollectionName: ALL_FIELDS_COLLECTION,
        requestNameSource: 'path'
      });
      await expandCollection(page, ALL_FIELDS_COLLECTION);

      await test.step('Verify requests are named from Path', async () => {
        await expect(sidebar.itemsIn(ALL_FIELDS_COLLECTION, '/users/{id}')).toBeVisible();
        await expect(sidebar.itemsIn(ALL_FIELDS_COLLECTION, '/users')).toHaveCount(2);
      });
    }
  );

  test(
    'TC-8610: Verify a missing field falls back',
    { tag: '@sanity' },
    async ({ page, createTmpDir }) => {
      const { sidebar } = buildCommonLocators(page);

      await importCollection(page, missingFieldsSpec, await createTmpDir('openapi-naming-fallback-summary'), {
        expectedCollectionName: MISSING_FIELDS_COLLECTION,
        requestNameSource: 'summary'
      });
      await expandCollection(page, MISSING_FIELDS_COLLECTION);
      await test.step('Verify fallback names with Naming requests set to Summary', async () => {
        for (const name of FALLBACK_UNIQUE_NAMES) {
          await expect(sidebar.itemsIn(MISSING_FIELDS_COLLECTION, name)).toBeVisible();
        }
        await expect(sidebar.itemsIn(MISSING_FIELDS_COLLECTION, '/nothing')).toHaveCount(2);
      });
      await closeAllCollections(page);

      await importCollection(page, missingFieldsSpec, await createTmpDir('openapi-naming-fallback-operation-id'), {
        expectedCollectionName: MISSING_FIELDS_COLLECTION,
        requestNameSource: 'operationId'
      });
      await expandCollection(page, MISSING_FIELDS_COLLECTION);
      await test.step('Verify fallback names with Naming requests set to operationId', async () => {
        for (const name of FALLBACK_UNIQUE_NAMES) {
          await expect(sidebar.itemsIn(MISSING_FIELDS_COLLECTION, name)).toBeVisible();
        }
        await expect(sidebar.itemsIn(MISSING_FIELDS_COLLECTION, '/nothing')).toHaveCount(2);
      });
      await closeAllCollections(page);

      await importCollection(page, missingFieldsSpec, await createTmpDir('openapi-naming-fallback-description'), {
        expectedCollectionName: MISSING_FIELDS_COLLECTION,
        requestNameSource: 'description'
      });
      await expandCollection(page, MISSING_FIELDS_COLLECTION);
      await test.step('Verify fallback names with Naming requests set to Description', async () => {
        for (const name of FALLBACK_UNIQUE_NAMES) {
          await expect(sidebar.itemsIn(MISSING_FIELDS_COLLECTION, name)).toBeVisible();
        }
        await expect(sidebar.itemsIn(MISSING_FIELDS_COLLECTION, '/nothing')).toHaveCount(2);
      });
      await closeAllCollections(page);

      await importCollection(page, missingFieldsSpec, await createTmpDir('openapi-naming-fallback-path'), {
        expectedCollectionName: MISSING_FIELDS_COLLECTION,
        requestNameSource: 'path'
      });
      await expandCollection(page, MISSING_FIELDS_COLLECTION);
      await test.step('Verify Path names when fields are missing', async () => {
        for (const name of ['/only-operation-id', '/only-description', '/only-summary']) {
          await expect(sidebar.itemsIn(MISSING_FIELDS_COLLECTION, name)).toBeVisible();
        }
        await expect(sidebar.itemsIn(MISSING_FIELDS_COLLECTION, '/nothing')).toHaveCount(2);
      });
    }
  );

  test('saves the Naming requests choice in the OpenAPI sync config', async ({ page, createTmpDir }) => {
    const importDir = await createTmpDir('openapi-request-naming-sync');

    await importCollection(page, syncSpec, importDir, {
      expectedCollectionName: SYNC_COLLECTION,
      requestNameSource: 'operationId',
      checkForSpecUpdates: true
    });

    await test.step('Verify the choice is saved in the sync config', async () => {
      const collectionDir = path.join(importDir, SYNC_COLLECTION);
      expectSyncedWithSpec(collectionDir, readOpenApiSyncConfig(collectionDir), syncSpec, {
        requestNameSource: 'operationId'
      });
    });
  });
});
