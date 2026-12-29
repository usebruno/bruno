import { test, expect, closeElectronApp, type Page } from '../../../playwright';
import { buildCommonLocators, buildPreferencesLocators, closePreferences, openCollectionFromPath, openPreferences, openRequest, selectPreferencesTab } from '../../../pages';
import { waitForReadyPage } from '../../../utils';

test.describe('Preferences Cache UI', () => {
  test.describe('with file cache enabled', () => {
    let page: Page;

    test.beforeEach(async ({ restartApp }) => {
      page = await waitForReadyPage(await restartApp());

      await openRequest(page, 'cache-test', 'cached-request');
      await openPreferences(page);
      await selectPreferencesTab(page, 'Cache');
    });

    test('TC-2356: Manual Cache Removal Button Visibility and Label in Preferences UI Cache Management Section', { tag: '@sanity' }, async () => {
      const { cache } = buildPreferencesLocators(page);

      await test.step('Verify the clear button is visible and labelled', async () => {
        await expect(cache.fileClearButton()).toBeVisible();
        await expect(cache.fileClearButton()).toHaveAccessibleName('Clear cache');
      });
    });

    test('TC-2351: Cache Toggle State Persistence Across Preferences UI Sessions', { tag: '@sanity' }, async () => {
      const { cache, requestTab } = buildPreferencesLocators(page);

      await test.step('Turn the file cache off', async () => {
        await expect(cache.fileEnabledCheckbox()).toBeChecked();
        await cache.fileEnabledToggle().click();
        await expect(cache.fileEnabledCheckbox()).not.toBeChecked();
      });

      await closePreferences(page);
      await expect(requestTab()).toBeHidden();
      await openPreferences(page);
      await selectPreferencesTab(page, 'Cache');

      await test.step('Verify the file cache is still off', async () => {
        await expect(cache.fileEnabledCheckbox()).not.toBeChecked();
      });
    });

    test('TC-2357: Clicking Manual Cache Removal Button Triggers Immediate Cache Clear and UI Reflects Updated State', { tag: '@sanity' }, async () => {
      const { cache } = buildPreferencesLocators(page);
      const { toast } = buildCommonLocators(page);

      await test.step('Clear the file cache', async () => {
        await cache.fileClearButton().click();
      });

      await test.step('Verify the confirmation toast and that the clear button is disabled', async () => {
        await expect(toast.byMessage('File cache cleared')).toBeVisible();
        await expect(cache.fileClearButton()).toBeDisabled();
      });
    });

    test('TC-2353: Cache Size Display Updates to Zero After Manual Cache Removal via Preferences UI', { tag: '@sanity' }, async () => {
      const { cache } = buildPreferencesLocators(page);

      await test.step('Clear a populated file cache', async () => {
        await cache.fileClearButton().click();
      });

      await test.step('Verify the cache size is zero', async () => {
        await expect(cache.fileSize()).toHaveText('0B');
      });
    });
  });

  test('TC-2354: Cache Size Display Shows Zero When Cache is Disabled in Preferences UI', { tag: '@sanity' }, async ({
    launchElectronApp,
    collectionFixturePath
  }) => {
    const app = await launchElectronApp();
    const page = await waitForReadyPage(app);
    const { cache } = buildPreferencesLocators(page);

    await openCollectionFromPath(page, app, collectionFixturePath!);
    await openRequest(page, 'cache-test', 'cached-request');
    await openPreferences(page);
    await selectPreferencesTab(page, 'Cache');

    await test.step('Verify the file cache is off and its size is zero', async () => {
      await expect(cache.fileEnabledCheckbox()).not.toBeChecked();
      await expect(cache.fileSize()).toHaveText('0B');
    });

    await closeElectronApp(app);
  });
});
