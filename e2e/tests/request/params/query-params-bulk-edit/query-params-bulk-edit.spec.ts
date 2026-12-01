import { test, expect } from '../../../../playwright';
import { buildCommonLocators, openRequest, selectRequestPaneTab } from '../../../../pages';
import {
  addQueryParam,
  editQueryParamValue,
  switchQueryParamsToBulkEdit,
  switchQueryParamsToKeyValue,
  replaceQueryParamsInBulkEditor
} from '../../../../pages/request/params';

test.describe('Request query params Key/Value and Bulk Edit sync', () => {
  test('TC-731: verify Real-time synchronization between Key/Value and Bulk Edit views for query params', { tag: '@sanity' }, async ({ pageWithUserData: page }) => {
    const collectionName = 'QueryParamsBulkSync';
    const requestName = 'Echo params';
    const { request } = buildCommonLocators(page);
    const { queryParams } = request;

    await test.step('Open the request and wait for the Params table', async () => {
      await openRequest(page, collectionName, requestName);
      await selectRequestPaneTab(page, 'Params');
      await queryParams.table().waitFor({ state: 'visible' });
    });

    await test.step('Add the query param "existing: original" in Key/Value view', async () => {
      await addQueryParam(page, 'existing', 'original');
    });

    await test.step('Verify that the Key/Value table shows the added query param', async () => {
      await expect(queryParams.rowByName('existing')).toBeVisible();
      await expect(queryParams.valueByNameText('existing')).toHaveText('original');
    });

    await test.step('Click the Bulk Edit button', async () => {
      await switchQueryParamsToBulkEdit(page);
    });

    await test.step('Verify that Bulk Edit shows the existing param as key:value and hides the table', async () => {
      await expect(queryParams.bulkEditorLines()).toHaveText(['existing:original']);
      await expect(queryParams.table()).toBeHidden();
    });

    await test.step('Add "newParam:testValue" in Bulk Edit', async () => {
      await replaceQueryParamsInBulkEditor(page, 'existing:original\nnewParam:testValue');
    });

    await test.step('Click the Key/Value Edit button', async () => {
      await switchQueryParamsToKeyValue(page);
    });

    await test.step('Verify that the param added in Bulk Edit appears in Key/Value view', async () => {
      await expect(queryParams.bulkEditor()).toBeHidden();
      await expect(queryParams.rowByName('newParam')).toBeVisible();
      await expect(queryParams.valueByNameText('existing')).toHaveText('original');
      await expect(queryParams.valueByNameText('newParam')).toHaveText('testValue');
    });

    await test.step('Change the value of "existing" to "updated" in Key/Value view', async () => {
      await editQueryParamValue(page, 'existing', 'updated');
    });

    await test.step('Verify that the Key/Value table shows the updated value', async () => {
      await expect(queryParams.valueByNameText('existing')).toHaveText('updated');
    });

    await test.step('Click the Bulk Edit button', async () => {
      await switchQueryParamsToBulkEdit(page);
    });

    await test.step('Verify that Bulk Edit reflects the edit made in Key/Value view', async () => {
      await expect(queryParams.bulkEditorLines()).toHaveText(['existing:updated', 'newParam:testValue']);
      await expect(queryParams.table()).toBeHidden();
    });

    await test.step('Delete "newParam" in Bulk Edit', async () => {
      await replaceQueryParamsInBulkEditor(page, 'existing:updated');
    });

    await test.step('Click the Key/Value Edit button', async () => {
      await switchQueryParamsToKeyValue(page);
    });

    await test.step('Verify that the param deleted in Bulk Edit is gone from Key/Value view', async () => {
      await expect(queryParams.bulkEditor()).toBeHidden();
      await expect(queryParams.rowByName('existing')).toBeVisible();
      await expect(queryParams.valueByNameText('existing')).toHaveText('updated');
      await expect(queryParams.rowByName('newParam')).toHaveCount(0);
    });

    await test.step('Click the Bulk Edit button and add "rapid:one"', async () => {
      await switchQueryParamsToBulkEdit(page);
      await replaceQueryParamsInBulkEditor(page, 'existing:updated\nrapid:one');
    });

    await test.step('Click the Key/Value Edit button', async () => {
      await switchQueryParamsToKeyValue(page);
    });

    await test.step('Verify that "rapid" shows the value "one" in Key/Value view', async () => {
      await expect(queryParams.bulkEditor()).toBeHidden();
      await expect(queryParams.valueByNameText('rapid')).toHaveText('one');
    });

    await test.step('Change the value of "rapid" to "two" in Key/Value view', async () => {
      await editQueryParamValue(page, 'rapid', 'two');
    });

    await test.step('Verify that the Key/Value table shows the value "two"', async () => {
      await expect(queryParams.valueByNameText('rapid')).toHaveText('two');
    });

    await test.step('Click the Bulk Edit button', async () => {
      await switchQueryParamsToBulkEdit(page);
    });

    await test.step('Verify that Bulk Edit shows the latest values', async () => {
      await expect(queryParams.bulkEditorLines()).toHaveText(['existing:updated', 'rapid:two']);
      await expect(queryParams.table()).toBeHidden();
    });

    await test.step('Click the Key/Value Edit button', async () => {
      await switchQueryParamsToKeyValue(page);
    });

    await test.step('Verify that the Key/Value table still shows the value "two"', async () => {
      await expect(queryParams.bulkEditor()).toBeHidden();
      await expect(queryParams.valueByNameText('rapid')).toHaveText('two');
    });
  });
});
