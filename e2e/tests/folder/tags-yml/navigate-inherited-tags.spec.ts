import { test, expect } from '../../../playwright';
import {
  expandInheritedTags,
  openFolderSettingsByPath,
  selectRequestPaneTab,
  buildCommonLocators
} from '../../../pages';

const COLLECTION_NAME = 'folder-tags-yml';

test.describe('Folder Tags (YAML) — inherited tag navigation', () => {
  test('opens the source folder\'s Settings tab when an inherited tag is clicked', async ({ pageWithUserData: page }) => {
    const locators = buildCommonLocators(page);

    await openFolderSettingsByPath(page, COLLECTION_NAME, ['api', 'v2']);
    await locators.sidebar.itemsIn(COLLECTION_NAME, 'reports-tags').click();
    await expect(locators.tabs.activeRequestTab()).toContainText('reports-tags');
    await selectRequestPaneTab(page, 'Settings');

    await test.step('From a request, "v2" opens the v2 folder', async () => {
      await expandInheritedTags(page);
      await locators.tags.inheritedItem('v2').click();
      await expect(locators.tabs.activeRequestTab()).toContainText('v2');
      await expect(locators.paneTabs.folderSettingsTab('settings')).toContainClass('active');
      await expect(locators.tags.ownItem('v2')).toBeVisible();
    });

    await test.step('From a folder, "api" opens the api folder', async () => {
      await expandInheritedTags(page);
      await locators.tags.inheritedItem('api').click();
      await expect(locators.tabs.activeRequestTab()).toContainText('api');
      await expect(locators.paneTabs.folderSettingsTab('settings')).toContainClass('active');
      await expect(locators.tags.ownItem('api')).toBeVisible();
      await expect(locators.tags.inheritedToggle()).toBeHidden();
    });

    await test.step('Returning to the v2 tab keeps its list expanded until it is collapsed', async () => {
      await locators.tabs.tabByName('v2').click();
      await expect(locators.tags.ownItem('v2')).toBeVisible();
      await expect(locators.tags.inheritedToggle()).toHaveAttribute('aria-expanded', 'true');
      await expect(locators.tags.inheritedItem('api')).toBeVisible();

      await locators.tags.inheritedToggle().click();
      await expect(locators.tags.inheritedToggle()).toHaveAttribute('aria-expanded', 'false');
    });
  });
});
