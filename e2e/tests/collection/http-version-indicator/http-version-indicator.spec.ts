import { test, expect } from '../../../playwright';
import {
  buildCollectionHttpLocators,
  buildRequestTabsLocators,
  closeAllCollections,
  createCollection,
  selectCollectionPaneTab
} from '../../../pages';

test.describe('HTTP version status dot in collection settings', () => {
  test.afterEach(async ({ page }) => {
    await closeAllCollections(page);
  });

  test('Settings > HTTP row and the Settings tab show the status dot once a collection HTTP version is set', async ({
    page,
    createTmpDir
  }) => {
    const collectionName = 'test-http-version-indicator';
    const http = buildCollectionHttpLocators(page);
    const tabs = buildRequestTabsLocators(page);
    const httpRow = page.getByTestId('collection-settings-tab-http');
    const settingsTab = page.getByTestId('collection-settings-tab-settings');

    await test.step('Create a fresh collection (opens collection settings tab)', async () => {
      await createCollection(page, collectionName, await createTmpDir());
    });

    await test.step('Open Settings > HTTP', async () => {
      await selectCollectionPaneTab(page, 'http');
    });

    await test.step('Verify no dot while the HTTP version is Inherit', async () => {
      await expect(http.versionTrigger()).toContainText('Inherit');
      await expect(httpRow.getByTestId('status-dot')).toBeHidden();
      await expect(settingsTab.getByTestId('status-dot')).toBeHidden();
    });

    await test.step('Set the collection HTTP version to HTTP/2 and save', async () => {
      await http.versionTrigger().click();
      await http.versionOption('HTTP/2').click();
      await expect(http.versionTrigger()).toContainText('HTTP/2');
      await http.saveBtn().click();
      await expect(tabs.tabDraftIndicator(tabs.collectionSettingsTab())).toBeHidden();
    });

    await test.step('Leave the Settings tab, then come back to it', async () => {
      await selectCollectionPaneTab(page, 'overview');
      await expect(httpRow).toBeHidden();
      await selectCollectionPaneTab(page, 'http');
    });

    await test.step('Verify the HTTP row and the Settings tab show the status dot', async () => {
      await expect(http.versionTrigger()).toContainText('HTTP/2');
      await expect(httpRow.getByTestId('status-dot')).toBeVisible();
      await expect(settingsTab.getByTestId('status-dot')).toBeVisible();
    });
  });
});
