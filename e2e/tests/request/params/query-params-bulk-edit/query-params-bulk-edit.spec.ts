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
    const { queryParams } = buildCommonLocators(page).request;

    await test.step('Open the request and select the Params tab', async () => {
      await openRequest(page, collectionName, requestName);
      await selectRequestPaneTab(page, 'Params');
      await queryParams.table().waitFor({ state: 'visible' });
    });

    await test.step('Add the query param "existing: original" and switch to Bulk Edit', async () => {
      await addQueryParam(page, 'existing', 'original');
      await switchQueryParamsToBulkEdit(page);
    });

    await test.step('Verify that Bulk Edit shows "existing:original"', async () => {
      await expect(queryParams.bulkEditorLines()).toHaveText(['existing:original']);
    });

    await test.step('Add "newParam:testValue" below "existing:original" in Bulk Edit and switch to Key/Value view', async () => {
      await replaceQueryParamsInBulkEditor(page, 'existing:original\nnewParam:testValue');
      await switchQueryParamsToKeyValue(page);
    });

    await test.step('Verify that Key/Value shows "existing" as "original" and "newParam" as "testValue"', async () => {
      await expect(queryParams.valueByNameText('existing')).toHaveText('original');
      await expect(queryParams.valueByNameText('newParam')).toHaveText('testValue');
    });

    await test.step('Change "existing" to "updated" in Key/Value view and switch to Bulk Edit', async () => {
      await editQueryParamValue(page, 'existing', 'updated');
      await switchQueryParamsToBulkEdit(page);
    });

    await test.step('Verify that Bulk Edit shows "existing:updated" and "newParam:testValue"', async () => {
      await expect(queryParams.bulkEditorLines()).toHaveText(['existing:updated', 'newParam:testValue']);
    });

    await test.step('Delete "newParam:testValue" in Bulk Edit and switch to Key/Value view', async () => {
      await replaceQueryParamsInBulkEditor(page, 'existing:updated');
      await switchQueryParamsToKeyValue(page);
    });

    await test.step('Verify that Key/Value shows "existing" as "updated" and has no "newParam" row', async () => {
      await expect(queryParams.valueByNameText('existing')).toHaveText('updated');
      await expect(queryParams.rowByName('newParam')).toHaveCount(0);
    });

    await test.step('Switch to Bulk Edit, add "rapid:one" below "existing:updated", and switch to Key/Value view', async () => {
      await switchQueryParamsToBulkEdit(page);
      await replaceQueryParamsInBulkEditor(page, 'existing:updated\nrapid:one');
      await switchQueryParamsToKeyValue(page);
    });

    await test.step('Verify that Key/Value shows "rapid" as "one"', async () => {
      await expect(queryParams.valueByNameText('rapid')).toHaveText('one');
    });

    await test.step('Change "rapid" to "two" in Key/Value view and switch to Bulk Edit', async () => {
      await editQueryParamValue(page, 'rapid', 'two');
      await switchQueryParamsToBulkEdit(page);
    });

    await test.step('Verify that Bulk Edit shows "existing:updated" and "rapid:two"', async () => {
      await expect(queryParams.bulkEditorLines()).toHaveText(['existing:updated', 'rapid:two']);
    });

    await test.step('Click the Key/Value Edit button', async () => {
      await switchQueryParamsToKeyValue(page);
    });

    await test.step('Verify that Key/Value shows "rapid" as "two"', async () => {
      await expect(queryParams.valueByNameText('rapid')).toHaveText('two');
    });
  });
});
