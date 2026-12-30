import { test, expect, closeElectronApp } from '../../../playwright';
import {
  buildCommonLocators,
  openPreferences,
  selectPreferencesTab,
  setRequestTimeoutPreference
} from '../../../pages';
import { waitForReadyPage } from '../../../utils';

test.describe('Preferences General layout and Request Timeout', () => {
  test.describe('Visible General settings', () => {
    test.afterEach(async ({ page }) => {
      await setRequestTimeoutPreference(page, '0');
    });

    test('TC-7194: Verify the General tab shows six labelled groups with every setting in exactly one group', { tag: '@sanity' }, async ({
      page
    }) => {
      const { preferences } = buildCommonLocators(page);

      await test.step('Open General preferences and assert the labelled groups in order', async () => {
        await openPreferences(page);
        await selectPreferencesTab(page, 'General');

        await expect(preferences.general.settingsGroupTitles()).toHaveText([
          'Requests',
          'Certificates',
          'Cookies & Authorization',
          'Auto Save',
          'Response',
          'Default Location'
        ]);
      });

      await test.step('Controls listed under Requests Label', async () => {
        const requests = preferences.general.inGroup('Requests');
        await expect(requests.httpVersionTrigger()).toBeVisible();
        await expect(requests.requestTimeoutInput()).toBeVisible();
      });

      await test.step('Controls listed under Certificates Label', async () => {
        const certificates = preferences.general.inGroup('Certificates');
        await expect(certificates.sslVerificationCheckbox()).toBeVisible();
        await expect(certificates.customCaCertificateCheckbox()).toBeVisible();
        await expect(certificates.selectCaCertificateButton()).toBeVisible();
        await expect(certificates.keepDefaultCaCertificatesCheckbox()).toBeVisible();
      });

      await test.step('Controls listed under Cookies & Authorization Label', async () => {
        const cookies = preferences.general.inGroup('Cookies & Authorization');
        await expect(cookies.storeCookiesCheckbox()).toBeVisible();
        await expect(cookies.sendCookiesCheckbox()).toBeVisible();
        await expect(cookies.oauth2SystemBrowserCheckbox()).toBeVisible();
      });

      await test.step('Controls listed under Auto Save Label', async () => {
        const autoSave = preferences.general.inGroup('Auto Save');
        await expect(autoSave.autoSaveEnabled()).toBeVisible();
        await expect(autoSave.autoSaveInterval()).toBeVisible();
      });

      await test.step('Controls listed under Response Label', async () => {
        const response = preferences.general.inGroup('Response');
        await expect(response.maxPreviewSizeInput()).toBeVisible();
      });

      await test.step('Controls listed under Default Location Label', async () => {
        const defaultLocation = preferences.general.inGroup('Default Location');
        await expect(defaultLocation.settingsGroupDescription()).toBeVisible();
        await expect(defaultLocation.defaultLocationInput()).toBeVisible();
        await expect(defaultLocation.defaultLocationBrowse()).toBeVisible();
      });
    });

    test('TC-7201: Verify Request Timeout shows its non-numeric error after the first exit from the field, then updates while typing', { tag: '@sanity' }, async ({
      page
    }) => {
      const { preferences } = buildCommonLocators(page);
      const timeout = preferences.general.requestTimeoutInput();
      const error = preferences.general.requestTimeoutError();

      await openPreferences(page);
      await selectPreferencesTab(page, 'General');

      await test.step('Type a non-numeric value without leaving the field', async () => {
        await timeout.click();
        await timeout.fill('abc');
        await expect(error).toBeHidden();
      });

      await test.step('Leave the field to show the non-numeric error', async () => {
        await timeout.press('Tab');
        await expect(error).toHaveText('Request Timeout must be a number');
      });

      await test.step('Typing a valid number clears the error while focused', async () => {
        await timeout.fill('1000');
        await expect(error).toBeHidden();
      });

      await test.step('Appending a letter shows the error immediately', async () => {
        await timeout.press('End');
        await timeout.press('x');
        await expect(timeout).toHaveValue('1000x');
        await expect(error).toHaveText('Request Timeout must be a number');
      });

      await test.step('Removing the letter clears the error immediately', async () => {
        await timeout.press('Backspace');
        await expect(timeout).toHaveValue('1000');
        await expect(error).toBeHidden();
      });

      await test.step('Leaving a valid value keeps the error hidden', async () => {
        await timeout.press('Tab');
        await expect(error).toBeHidden();
      });

      await test.step('Leaving and reopening General restarts first-edit behavior', async () => {
        await selectPreferencesTab(page, 'Themes');
        await selectPreferencesTab(page, 'General');
        await expect(timeout).toHaveValue('1000');

        await timeout.fill('abc');
        await expect(error).toBeHidden();
        await timeout.press('Tab');
        await expect(error).toHaveText('Request Timeout must be a number');

        await timeout.fill('1000');
        await expect(error).toBeHidden();
      });
    });
  });

  test('TC-7207: Verify an invalid Request Timeout is never saved', { tag: '@sanity' }, async ({
    launchElectronApp,
    createTmpDir
  }) => {
    const userDataPath = await createTmpDir('tc-7207-userdata');

    let app = await launchElectronApp({ userDataPath });
    let page = await waitForReadyPage(app);
    let preferences = buildCommonLocators(page).preferences;
    let timeout = preferences.general.requestTimeoutInput();
    let error = preferences.general.requestTimeoutError();

    try {
      await test.step('Open Preferences → General and set a valid timeout', async () => {
        await openPreferences(page);
        await selectPreferencesTab(page, 'General');
        await expect(timeout).toHaveValue('0');
        await timeout.fill('3000');
      });

      await test.step('Enter an invalid timeout and leave the field', async () => {
        await timeout.fill('-1');
        await timeout.press('Tab');
        await expect(error).toHaveText('Request Timeout must be greater than or equal to 0');
      });

      await test.step('Switch tabs and confirm the last valid value remains', async () => {
        await selectPreferencesTab(page, 'Themes');
        await selectPreferencesTab(page, 'General');
        await expect(timeout).toHaveValue('3000');
      });

      await test.step('Quit and relaunch the app — timeout stays 3000', async () => {
        await closeElectronApp(app);
        app = await launchElectronApp({ userDataPath });
        page = await waitForReadyPage(app);
        preferences = buildCommonLocators(page).preferences;
        timeout = preferences.general.requestTimeoutInput();

        await openPreferences(page);
        await selectPreferencesTab(page, 'General');
        await expect(timeout).toHaveValue('3000');
      });
    } finally {
      await closeElectronApp(app);
    }
  });
});
