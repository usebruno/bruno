import { test, expect } from '../../../../playwright';
import {
  buildCommonLocators,
  expandTimelineEntry,
  openCollectionSettings,
  openRequest,
  selectResponsePaneTab,
  sendRequest
} from '../../../../pages';
import { openCollectionHeadersTab, pickHeaderHint } from '../../../../pages/collection/settings-headers';
import { fillRequestHeaderName, fillRequestHeaderValue } from '../../../../pages/request/headers';

test.describe('Collection settings headers', () => {
  test('TC-2625: Navigate to Headers Tab from API Collection UI', { tag: '@sanity' }, async ({ pageWithUserData: page }) => {
    const collectionName = 'HeadersNavigate';
    const { paneTabs, collectionSettingsHeaders } = buildCommonLocators(page);

    await test.step('Open the collection settings and wait for the Overview tab', async () => {
      await openCollectionSettings(page, collectionName);
      await paneTabs.collectionSettingsTab('overview').waitFor({ state: 'visible' });
    });

    await test.step('Select the Overview tab', async () => {
      await paneTabs.collectionSettingsTab('overview').click();
    });

    await test.step('Select the Headers tab', async () => {
      await paneTabs.collectionSettingsTab('headers').click();
    });

    await test.step('Verify that Headers becomes the active tab', async () => {
      await expect(paneTabs.collectionSettingsTab('headers')).toContainClass('active');
    });

    await test.step('Verify that the header table, Bulk Edit, and Save buttons are shown', async () => {
      await expect(collectionSettingsHeaders.nameColumnHeader()).toBeVisible();
      await expect(collectionSettingsHeaders.valueColumnHeader()).toBeVisible();
      await expect(collectionSettingsHeaders.bulkEditToggle()).toBeVisible();
      await expect(collectionSettingsHeaders.saveButton()).toBeVisible();
    });
  });

  test('TC-2626: Add a Single Request Header with Valid Name and Value', { tag: '@sanity' }, async ({ pageWithUserData: page }) => {
    const collectionName = 'HeadersAdd';
    const { collectionSettingsHeaders } = buildCommonLocators(page);

    await test.step('Open the Headers tab of the collection', async () => {
      await openCollectionHeadersTab(page, collectionName);
    });

    await test.step('Verify that the table starts with one empty row', async () => {
      await expect(collectionSettingsHeaders.rows()).toHaveCount(1);
    });

    await test.step('Choose Content-Type from the name suggestions', async () => {
      await pickHeaderHint(
        page,
        collectionSettingsHeaders.nameEditor(collectionSettingsHeaders.rows().first()),
        'Content-Ty',
        'Content-Type'
      );
    });

    await test.step('Choose application/json from the value suggestions', async () => {
      await pickHeaderHint(
        page,
        collectionSettingsHeaders.valueEditor(collectionSettingsHeaders.rows().first()),
        'application/js',
        'application/json'
      );
    });

    await test.step('Verify collection headers table shows the header that was entered', async () => {
      const row = collectionSettingsHeaders.rowByName('Content-Type');
      await expect(collectionSettingsHeaders.nameEditorLines(row)).toHaveText(['Content-Type']);
      await expect(collectionSettingsHeaders.valueEditorLines(row)).toHaveText(['application/json']);
    });
  });

  test('TC-2627: Save Added Headers Using the Save Button', { tag: '@sanity' }, async ({ pageWithUserData: page }) => {
    const collectionName = 'HeadersSave';
    const requestName = 'Echo headers';
    const headerName = 'X-Collection';
    const headerValue = 'from-collection';
    const { toast, timeline, timelineHeaders, collectionSettingsHeaders, response } = buildCommonLocators(page);

    await test.step('Open the Headers tab of the collection', async () => {
      await openCollectionHeadersTab(page, collectionName);
    });

    await test.step('Enter a header on the Headers tab', async () => {
      const row = collectionSettingsHeaders.rows().first();
      await fillRequestHeaderName(page, row, headerName);
      await fillRequestHeaderValue(page, row, headerValue);
    });

    await test.step('Click on Save', async () => {
      await collectionSettingsHeaders.saveButton().click();
    });

    await test.step('Verify that the toast message is as expected', async () => {
      await expect(toast.byMessage('Collection Settings saved successfully')).toBeVisible();
    });

    await test.step('Send the collection request', async () => {
      await openRequest(page, collectionName, requestName);
      await sendRequest(page);
    });

    await test.step('Verify that the response status is 200', async () => {
      await expect(response.statusCode()).toContainText('200');
    });

    await test.step('Open the request Timeline entry', async () => {
      await selectResponsePaneTab(page, 'Timeline');
      await expandTimelineEntry(page, timeline.entriesOfKind('main').first());
    });

    await test.step('Verify that the saved header is on the request timeline', async () => {
      await expect(timelineHeaders.value(headerName)).toHaveText(headerValue);
    });
  });

  test('TC-2629: Toggle Between Key/Value View and Bulk Edit View', { tag: '@sanity' }, async ({ pageWithUserData: page }) => {
    const collectionName = 'HeadersBulk';
    const headerName = 'X-Bulk';
    const headerValue = 'bulk-value';
    const { collectionSettingsHeaders } = buildCommonLocators(page);

    await test.step('Open the Headers tab of the collection', async () => {
      await openCollectionHeadersTab(page, collectionName);
    });

    await test.step('Add a header on the Headers tab', async () => {
      const row = collectionSettingsHeaders.rows().first();
      await fillRequestHeaderName(page, row, headerName);
      await fillRequestHeaderValue(page, row, headerValue);
    });

    await test.step('Click the Bulk Edit button', async () => {
      await collectionSettingsHeaders.bulkEditToggle().click();
    });

    await test.step('Verify that Bulk Edit shows the header as text', async () => {
      await expect(collectionSettingsHeaders.bulkEditor()).toBeVisible();
      await expect(collectionSettingsHeaders.bulkEditorLines()).toHaveText([`${headerName}:${headerValue}`]);
      await expect(collectionSettingsHeaders.table()).toBeHidden();
    });

    await test.step('Click the Key/Value Edit button', async () => {
      await collectionSettingsHeaders.keyValueEditToggle().click();
    });

    await test.step('Verify that Key/Value Edit restores the table row', async () => {
      await expect(collectionSettingsHeaders.bulkEditor()).toBeHidden();
      const row = collectionSettingsHeaders.rowByName(headerName);
      await expect(collectionSettingsHeaders.nameEditorLines(row)).toHaveText([headerName]);
      await expect(collectionSettingsHeaders.valueEditorLines(row)).toHaveText([headerValue]);
    });
  });
});
