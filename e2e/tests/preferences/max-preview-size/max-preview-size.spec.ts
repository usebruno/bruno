import { DEFAULT_MAX_PREVIEW_SIZE_MB } from '@usebruno/common';
import { test, expect, Page } from '../../../playwright';
import {
  buildPreferencesLocators,
  closePreferences,
  openPreferences,
  selectPreferencesTab,
  setMaxPreviewSizePreference,
  setRequestTimeoutPreference
} from '../../../pages';

const openGeneralPreferences = async (page: Page) => {
  await openPreferences(page);
  await selectPreferencesTab(page, 'General');
};

const closeAndWaitForSave = async (page: Page) => {
  await closePreferences(page);
  await buildPreferencesLocators(page).openTab().waitFor({ state: 'detached' });
};

test.describe('Max response size preference', () => {
  test.afterEach(async ({ page }) => {
    await setMaxPreviewSizePreference(page, DEFAULT_MAX_PREVIEW_SIZE_MB);
    await setRequestTimeoutPreference(page, '0');
  });

  test('rejects a size over 500 MB and keeps the last saved size', async ({ page }) => {
    const { general } = buildPreferencesLocators(page);
    await setMaxPreviewSizePreference(page, 20);

    await test.step('Enter 501 and leave the field', async () => {
      await openGeneralPreferences(page);
      await general.maxPreviewSizeInput().fill('501');
      await general.maxPreviewSizeInput().blur();
      await expect(general.maxPreviewSizeError()).toHaveText('Max response size must be 500 MB or less');
    });

    await closeAndWaitForSave(page);

    await test.step('Reopen and find the last saved size', async () => {
      await openGeneralPreferences(page);
      await expect(general.maxPreviewSizeInput()).toHaveValue('20');
      await expect(general.maxPreviewSizeError()).toHaveCount(0);
      await closeAndWaitForSave(page);
    });
  });

  test('saves the 500 MB maximum', async ({ page }) => {
    const { general } = buildPreferencesLocators(page);

    await test.step('Enter 500 and leave the field', async () => {
      await openGeneralPreferences(page);
      await general.maxPreviewSizeInput().fill('500');
      await general.maxPreviewSizeInput().blur();
      await expect(general.maxPreviewSizeError()).toHaveCount(0);
    });

    await closeAndWaitForSave(page);

    await test.step('Reopen and find 500', async () => {
      await openGeneralPreferences(page);
      await expect(general.maxPreviewSizeInput()).toHaveValue('500');
      await closeAndWaitForSave(page);
    });
  });

  test('saves other General settings while the size field is cleared', async ({ page }) => {
    const { general } = buildPreferencesLocators(page);
    await setMaxPreviewSizePreference(page, 20);

    await test.step('Clear the size and change the request timeout', async () => {
      await openGeneralPreferences(page);
      await general.maxPreviewSizeInput().fill('');
      await general.maxPreviewSizeInput().blur();
      await general.requestTimeoutInput().fill('5000');
    });

    await closeAndWaitForSave(page);

    await test.step('Reopen and find the new timeout and the previous size', async () => {
      await openGeneralPreferences(page);
      await expect(general.requestTimeoutInput()).toHaveValue('5000');
      await expect(general.maxPreviewSizeInput()).toHaveValue('20');
      await closeAndWaitForSave(page);
    });
  });
});
