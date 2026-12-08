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
    requestTimeoutInput: () => page.locator('input[name="timeout"]'),
    /** The "HTTP Version" dropdown trigger on the General tab */
    httpVersionTrigger: () => page.getByTestId('general-http-version'),
    /** An option in the open "HTTP Version" dropdown (exact label match) */
    httpVersionOption: (label: string) => page.getByRole('menuitem', { name: label, exact: true }),
    maxPreviewSizeInput: () => page.locator('#maxPreviewSizeMB'),
    /** Validation message under the "Max Preview Size (in MB)" field */
    maxPreviewSizeError: () => page.getByTestId('maxPreviewSizeMB-error')
  },
  /** Locators on the Keybindings tab, each takes the action id (e.g. `triggerAutocomplete`) */
  keybindings: {
    /** The switch that turns all keybindings on or off; its checkbox is hidden, the label is clickable */
    enabledToggle: () => page.getByTestId('keybindings-enabled-toggle'),
    row: (action: string) => page.getByTestId(`keybinding-row-${action}`),
    input: (action: string) => page.getByTestId(`keybinding-input-${action}`),
    keycaps: (action: string) => page.getByTestId(`keybinding-input-${action}`).locator('.keycap'),
    resetButton: (action: string) => page.getByTestId(`keybinding-reset-${action}`)
  },
  /** Locators on the Themes tab */
  themes: {
    modeOption: (label: string) => page.locator('.theme-mode-selector').getByRole('button', { name: label, exact: true })
  },
  /** The open Preferences tab in the tab bar */
  openTab: () => page.locator('.request-tab').filter({ hasText: 'Preferences' }),
  /** Close control on the open Preferences tab */
  openTabCloseIcon: () => page.locator('.request-tab').filter({ hasText: 'Preferences' }).locator('.close-icon'),

  /** Locators for the System Proxy panel */
  systemProxy: buildSystemProxyModeLocators(page)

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
 * Pick a theme mode on the (already open) Themes tab of Preferences.
 * @param label - Light, Dark or System
 */
export const selectThemeMode = async (page: Page, label: 'Light' | 'Dark' | 'System') => {
  await test.step(`Select theme mode "${label}"`, async () => {
    const option = buildPreferencesLocators(page).themes.modeOption(label);
    await option.click();
    await expect(option).toHaveClass(/selected/);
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

const HTTP_VERSION_LABELS = { auto: 'Auto', http1: 'HTTP/1.1', http2: 'HTTP/2' } as const;
export type HttpVersionPreference = keyof typeof HTTP_VERSION_LABELS;

/* Set the global "HTTP Version" preference (General tab). Closing the Preferences
 * tab unmounts the form, which flushes its debounced save.
 */
export const setHttpVersionPreference = async (page: Page, version: HttpVersionPreference) => {
  const label = HTTP_VERSION_LABELS[version];
  await test.step(`Set global HTTP version preference to ${label}`, async () => {
    const preferences = buildPreferencesLocators(page);
    await openPreferences(page);
    await selectPreferencesTab(page, 'General');
    await preferences.general.httpVersionTrigger().click();
    await preferences.general.httpVersionOption(label).click();
    // Wait for the value to commit before closing so the debounced save flushes the new value on unmount
    await expect(preferences.general.httpVersionTrigger()).toHaveText(label);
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

export const setMaxPreviewSizePreference = async (page: Page, megabytes: number) => {
  await test.step(`Set max preview size preference to ${megabytes}MB`, async () => {
    const preferences = buildPreferencesLocators(page);
    await openPreferences(page);
    await selectPreferencesTab(page, 'General');
    await preferences.general.maxPreviewSizeInput().fill(String(megabytes));
    await closePreferences(page);
    await preferences.openTab().waitFor({ state: 'detached' });
  });
};
