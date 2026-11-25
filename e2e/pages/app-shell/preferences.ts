import { test, expect, Page } from '../../playwright';

/**
 * Locators for the Preferences dialog: the status-bar trigger that opens it
 * and the top-level tabs inside it (General, Themes, AI, ...).
 */
export const buildPreferencesLocators = (page: Page) => ({
  /** Status-bar button that opens the Preferences dialog */
  statusBarTrigger: () => page.getByRole('button', { name: 'Open Preferences' }),
  /** A top-level tab inside the Preferences dialog (exact name match) */
  tab: (name: string) => page.getByRole('tab', { name, exact: true }),
  /** The Preferences request tab (used to close the dialog) */
  requestTab: () => page.locator('.request-tab').filter({ hasText: 'Preferences' }),

  /** Locators on the General panel */
  general: {
    autoSaveEnabled: () => page.locator('#autoSaveEnabled'),
    autoSaveInterval: () => page.locator('#autoSaveInterval'),
    /** The "Request Timeout (in ms)" field on the General tab */
    requestTimeoutInput: () => page.locator('input[name="timeout"]')
  },
  /** Locators on the Keybindings tab, each takes the action id (e.g. `triggerAutocomplete`) */
  keybindings: {
    row: (action: string) => page.getByTestId(`keybinding-row-${action}`),
    input: (action: string) => page.getByTestId(`keybinding-input-${action}`),
    resetButton: (action: string) => page.getByTestId(`keybinding-reset-${action}`)
  },
  /** The open Preferences tab in the tab bar */
  openTab: () => page.locator('.request-tab').filter({ hasText: 'Preferences' }),
  /** Close control on the open Preferences tab */
  openTabCloseIcon: () => page.locator('.request-tab').filter({ hasText: 'Preferences' }).locator('.close-icon'),

  /** Locators for the System Proxy panel */
  systemProxy: buildSystemProxyModeLocators(page),

  /** Locators on the Beta tab */
  beta: {
    /** Radio for a "Responses with both Content-Length and Transfer-Encoding" mode (e.g. `narrow-flag`) */
    contentLengthWithTransferEncodingMode: (mode: string) =>
      page.getByTestId(`content-length-with-transfer-encoding-${mode}`).locator('input[type="radio"]')
  }

});

const buildSystemProxyModeLocators = (page: Page) => ({
  /** Returns the locator for the System Proxy mode radio button */
  systemProxyMode: () => page.getByRole('radio', { name: 'System Proxy' }),
  /** The "Refresh" button in the System Proxy panel */
  systemProxyRefreshButton: () => page.getByTestId('system-proxy-refresh-button'),
  /** The "Last refreshed at <timestamp>" label in the System Proxy panel */
  systemProxyLastRefreshedLabel: () => page.getByTestId('system-proxy-last-refreshed')
});

/**
 * Open the Preferences dialog via the status bar. Waits for the app to finish
 * loading first so the status bar is interactive.
 */
export const openPreferences = async (page: Page) => {
  await test.step('Open Preferences', async () => {
    const preferences = buildPreferencesLocators(page);
    await page.locator('[data-app-state="loaded"]').waitFor();
    await preferences.statusBarTrigger().click();
  });
};

/**
 * Switch to a top-level tab inside the (already open) Preferences dialog.
 */
export const selectPreferencesTab = async (page: Page, name: string) => {
  await test.step(`Select Preferences tab "${name}"`, async () => {
    const preferences = buildPreferencesLocators(page);
    await preferences.tab(name).click();
  });
};

/**
 * Close the (open) Preferences dialog by closing its request tab.
 */
export const closePreferences = async (page: Page) => {
  await test.step('Close Preferences', async () => {
    const preferences = buildPreferencesLocators(page);
    const tab = preferences.requestTab();
    await tab.hover();
    await tab.locator('.close-icon').click({ force: true });
  });
};

/**
 * Pick how responses with both Content-Length and Transfer-Encoding are read (Beta tab), then close Preferences.
 * The radio updates before the main process saves, so callers that send requests next should wait for the save.
 */
export const selectContentLengthWithTransferEncodingMode = async (page: Page, mode: string) => {
  await test.step(`Select Content-Length with Transfer-Encoding mode "${mode}"`, async () => {
    const preferences = buildPreferencesLocators(page);
    await openPreferences(page);
    await selectPreferencesTab(page, 'Beta');
    await preferences.beta.contentLengthWithTransferEncodingMode(mode).click();
    await expect(preferences.beta.contentLengthWithTransferEncodingMode(mode)).toBeChecked();
    await closePreferences(page);
  });
};

/**
 * Toggle Auto Save in Preferences (and optionally set the save-delay interval).
 * Opens Preferences, applies the change on the General tab, waits for the
 * preferences form to persist (500ms debounce), then closes the dialog.
 * @param options.enabled - Whether Auto Save should be on
 * @param options.intervalMs - Save delay in ms (min 500); only applied when enabling
 */
export const setAutoSave = async (
  page: Page,
  { enabled, intervalMs }: { enabled: boolean; intervalMs?: number }
) => {
  await test.step(`Set Auto Save ${enabled ? `on${intervalMs !== undefined ? ` (${intervalMs}ms)` : ''}` : 'off'}`, async () => {
    const preferences = buildPreferencesLocators(page);
    await openPreferences(page);
    await selectPreferencesTab(page, 'General');

    if (enabled) {
      await preferences.general.autoSaveEnabled().check();
      if (intervalMs !== undefined) {
        await preferences.general.autoSaveInterval().fill(String(intervalMs));
      }
    } else {
      await preferences.general.autoSaveEnabled().uncheck();
    }

    // The preferences form persists on a 500ms debounce.
    await page.waitForTimeout(800);
    await closePreferences(page);
  });
};

/* Set the global "Request Timeout (in ms)" preference (General tab) that a
 * request with timeout="inherit" falls back to. Closing the Preferences tab
 * unmounts the form, which flushes its debounced save.
 */
export const setRequestTimeoutPreference = async (page: Page, value: string) => {
  await test.step(`Set global request timeout preference to ${value}ms`, async () => {
    const preferences = buildPreferencesLocators(page);
    await openPreferences(page);
    await selectPreferencesTab(page, 'General');
    await preferences.general.requestTimeoutInput().fill(value);
    // Wait for the value to commit before closing so the debounced save flushes the new value on unmount
    await expect(preferences.general.requestTimeoutInput()).toHaveValue(value, { timeout: 5000 });
    await preferences.openTab().hover();
    await preferences.openTabCloseIcon().click({ force: true });
    await preferences.openTab().waitFor({ state: 'detached' });
  });
};

/**
* Open the System Proxy panel in the Preferences dialog and wait for the refresh button to be visible.
* @param page - The page object
*/

export const openSystemProxyPanel = async (page: Page) => {
  await openPreferences(page);
  await selectPreferencesTab(page, 'Proxy');

  const systemProxyLocators = buildPreferencesLocators(page).systemProxy;
  await systemProxyLocators.systemProxyMode().click();
  await systemProxyLocators.systemProxyRefreshButton().waitFor({ state: 'visible' });
};
