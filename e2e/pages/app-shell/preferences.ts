import { test, expect, type Locator, type Page } from '../../playwright';

/** General controls bound to a page or a single labelled settings group. */
const generalControls = (root: Page | Locator) => ({
  autoSaveEnabled: () => root.getByTestId('general-auto-save'),
  autoSaveInterval: () => root.getByTestId('general-auto-save-interval'),
  /** The "Request Timeout (in ms)" field on the General tab */
  requestTimeoutInput: () => root.getByTestId('general-request-timeout'),
  /** The "HTTP Version" dropdown trigger on the General tab */
  httpVersionTrigger: () => root.getByTestId('general-http-version'),
  maxPreviewSizeInput: () => root.getByTestId('general-max-preview-size'),
  sslVerificationCheckbox: () => root.getByTestId('general-ssl-verification'),
  customCaCertificateCheckbox: () => root.getByTestId('general-custom-ca-certificate'),
  selectCaCertificateButton: () => root.getByTestId('general-select-ca-certificate'),
  keepDefaultCaCertificatesCheckbox: () => root.getByTestId('general-keep-default-ca-certificates'),
  storeCookiesCheckbox: () => root.getByTestId('general-store-cookies'),
  sendCookiesCheckbox: () => root.getByTestId('general-send-cookies'),
  oauth2SystemBrowserCheckbox: () => root.getByTestId('general-oauth2-system-browser'),
  /** Default Location path input on the General tab */
  defaultLocationInput: () => root.getByTestId('general-default-location-input'),
  /** Browse control for Default Location on the General tab */
  defaultLocationBrowse: () => root.getByTestId('general-browse-default-location'),
  /** Description text under a labelled SettingsGroup */
  settingsGroupDescription: () => root.getByTestId('preferences-settings-group-description')
});

/**
 * Locators for the Preferences dialog: the status-bar trigger that opens it
 * and the top-level tabs inside it (General, Themes, AI, ...).
 */
export const buildPreferencesLocators = (page: Page) => {
  const general = generalControls(page);

  return {
    /** Status-bar button that opens the Preferences dialog */
    statusBarTrigger: () => page.getByRole('button', { name: 'Open Preferences' }),
    /** A top-level tab inside the Preferences dialog (exact name match) */
    tab: (name: string) => page.getByRole('tab', { name, exact: true }),
    /** The Preferences request tab (used to close the dialog) */
    requestTab: () => page.getByTestId('request-tab-preferences'),

    /** Locators on the General panel */
    general: {
      autoSaveEnabled: general.autoSaveEnabled,
      autoSaveInterval: general.autoSaveInterval,
      requestTimeoutInput: general.requestTimeoutInput,
      httpVersionTrigger: general.httpVersionTrigger,
      /** An option in the open "HTTP Version" dropdown (exact label match) */
      httpVersionOption: (label: string) => page.getByRole('menuitem', { name: label, exact: true }),
      maxPreviewSizeInput: general.maxPreviewSizeInput,
      /** Validation message under the "Max Preview Size (in MB)" field */
      maxPreviewSizeError: () => page.getByTestId('maxPreviewSizeMB-error'),
      /** Validation message under Request Timeout (ms) */
      requestTimeoutError: () => page.getByTestId('timeout-error'),
      defaultLocationInput: general.defaultLocationInput,
      defaultLocationBrowse: general.defaultLocationBrowse,
      /** All labelled SettingsGroup headings on the General tab, top to bottom */
      settingsGroupTitles: () => page.getByTestId('preferences-settings-group-title'),
      /** The same General controls, scoped to one labelled settings group */
      inGroup: (title: string) => {
        const group = page.getByTestId('preferences-settings-group').filter({
          has: page.getByRole('heading', { name: title, exact: true })
        });
        return generalControls(group);
      }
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
    /** The open Preferences tab in the tab bar */
    openTab: () => page.getByTestId('request-tab-preferences'),
    /** Close control on the open Preferences tab */
    openTabCloseIcon: () => page.getByTestId('request-tab-preferences').getByTestId('request-tab-close-icon'),
    /** True when the Preferences panel (sidebar tabs like General) is showing */
    panelOpen: () => page.getByTestId('preferences-tablist'),

    /** Locators for the System Proxy panel */
    systemProxy: buildSystemProxyModeLocators(page)
  };
};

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
 * loading first so the status bar is interactive. Idempotent when already open.
 * Waits for the Preferences panel (not just the request-tab chrome), because the
 * tab chrome can lag when the scratch collection is still hydrating.
 */
export const openPreferences = async (page: Page) => {
  await test.step('Open Preferences', async () => {
    const preferences = buildPreferencesLocators(page);
    await page.locator('[data-app-state="loaded"]').waitFor();
    await preferences.statusBarTrigger().waitFor({ state: 'visible', timeout: 15000 });
    // Workspace Overview means scratch collection tabs are mounted — Preferences needs that uid.
    await page.getByTestId('request-tab-workspaceOverview').waitFor({ state: 'visible', timeout: 30000 }).catch(() => undefined);
    if (!(await preferences.panelOpen().isVisible().catch(() => false))) {
      await preferences.statusBarTrigger().click({ force: true });
    }
    await preferences.panelOpen().waitFor({ state: 'visible', timeout: 15000 });
  });
};

/**
 * Switch to a top-level tab inside the (already open) Preferences dialog.
 */
export const selectPreferencesTab = async (page: Page, name: string) => {
  await test.step(`Select Preferences tab "${name}"`, async () => {
    const preferences = buildPreferencesLocators(page);
    const tab = preferences.tab(name);
    await tab.waitFor({ state: 'visible', timeout: 15000 });
    await tab.click();
  });
};

/**
 * Close the (open) Preferences dialog by closing its request tab.
 * Falls back to focusing Overview when the Preferences request-tab chrome is missing.
 */
export const closePreferences = async (page: Page) => {
  await test.step('Close Preferences', async () => {
    const preferences = buildPreferencesLocators(page);
    const tab = preferences.requestTab();
    if (await tab.isVisible().catch(() => false)) {
      const closeIcon = preferences.openTabCloseIcon();
      if (await closeIcon.count()) {
        await closeIcon.click({ force: true });
      } else {
        await tab.locator('.close-icon').click({ force: true });
      }
      await tab.waitFor({ state: 'hidden' }).catch(() => undefined);
      return;
    }

    if (await preferences.panelOpen().isVisible().catch(() => false)) {
      const overview = page.getByTestId('request-tab-workspaceOverview');
      if (await overview.isVisible().catch(() => false)) {
        await overview.click();
      }
      await preferences.panelOpen().waitFor({ state: 'hidden' }).catch(() => undefined);
    }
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
    await closePreferences(page);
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
    await closePreferences(page);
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
