import * as path from 'path';
import { test, expect } from '../../../playwright';
import {
  buildCommonLocators,
  closeAllCollections,
  importCollection,
  openRequest,
  selectRequestPaneTab,
  sendRequest
} from '../../../pages';

const collectionName = 'Unquoted Query Params';
const requestName = 'Query Request';

test.describe('TC-3177: Import Insomnia collection with unquoted query params', () => {
  test.afterEach(async ({ page }) => {
    await closeAllCollections(page);
  });

  test('Verify that insomnia imported requests with unquoted query params work', { tag: '@sanity' }, async ({
    page,
    createTmpDir
  }) => {
    const { sidebar, request, response } = buildCommonLocators(page);
    const insomniaFile = path.resolve(__dirname, 'fixtures', 'insomnia-v5-unquoted-query-params.yaml');

    await test.step('Import the Insomnia collection', async () => {
      await importCollection(page, insomniaFile, await createTmpDir('insomnia-unquoted-query-params'), {
        expectedCollectionName: collectionName
      });
      await expect(sidebar.collection(collectionName)).toBeVisible();
    });

    await test.step('Verify that query params keep the unquoted imported values', async () => {
      await openRequest(page, collectionName, requestName);
      await selectRequestPaneTab(page, 'Params');

      await expect(request.queryParams.valueByNameText('date')).toHaveText('2024-01-01');
      await expect(request.queryParams.valueByNameText('count')).toHaveText('42');
      await expect(request.queryParams.valueByNameText('enabled')).toHaveText('true');
      await expect(request.queryParams.valueByNameText('meal')).toHaveText('fish&chips');
    });

    await test.step('Verify that sending the request uses the imported query param values', async () => {
      await expect(request.urlLine()).toContainText('date=2024-01-01');
      await expect(request.urlLine()).toContainText('count=42');
      await expect(request.urlLine()).toContainText('enabled=true');

      await sendRequest(page, 200);
      await expect(response.body()).toContainText('"date": "2024-01-01"');
      await expect(response.body()).toContainText('"count": "42"');
      await expect(response.body()).toContainText('"enabled": "true"');
      await expect(response.body()).toContainText('"meal": "fish&chips"');
    });
  });
});
