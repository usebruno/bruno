import { test, expect, Page } from '../../playwright';
import { buildItemActionLocators } from '../sidebar/item-actions';
import { buildDropdownLocators } from '../shared-ui/dropdown';
import { buildPaneTabsLocators } from '../shared-ui/pane-tabs';
import { buildSidebarLocators, revealCollectionsTop } from '../sidebar/collection-tree';
import { buildRequestTabsLocators } from '../app-shell/tabs';
import { editCodeMirrorEditor } from '../shared-ui/code-editor';

export type PresetRequestType = 'http' | 'graphql' | 'grpc' | 'ws';

/**
 * Locators for the Presets tab in collection settings.
 */
export const buildCollectionPresetsLocators = (page: Page) => ({
  requestType: (type: PresetRequestType) =>
    page.getByTestId(`presets-request-type-${type}`),
  requestUrl: () => page.getByTestId('presets-request-url'),
  saveBtn: () => page.getByTestId('presets-save-btn'),
  defaultEnvironment: () => page.getByTestId('presets-default-environment'),
  defaultEnvironmentOption: (name: string) => page.locator('.dropdown-item').getByText(name, { exact: true })
});

/**
 * Locators for the HTTP section in collection settings (Settings > HTTP).
 */
export const buildCollectionHttpLocators = (page: Page) => ({
  versionTrigger: () => page.getByTestId('collection-http-version'),
  versionOption: (label: string) => page.locator('.dropdown-item').getByText(label, { exact: true }),
  saveBtn: () => page.getByTestId('collection-requests-save-btn')
});

/**
 * Locators for the GraphQL section in collection settings (Settings > GraphQL).
 */
export const buildCollectionGraphqlLocators = (page: Page) => ({
  versionTrigger: () => page.getByTestId('collection-graphql-http-version'),
  versionOption: (label: string) => page.locator('.dropdown-item').getByText(label, { exact: true }),
  saveBtn: () => page.getByTestId('collection-graphql-save-btn')
});

/**
 * Locators for content shown inside the collection settings pane panels.
 */
export const buildCollectionSettingsPanelLocators = (page: Page) => {
  const content = buildPaneTabsLocators(page).collectionSettingsContent;

  return {
    versionRow: () => content().getByTestId('info-version-row'),
    headersBulkEditToggle: () => content().getByTestId('bulk-edit-toggle'),
    varsPanel: () => content().getByTestId('collection-vars-panel'),
    authModeSelector: () => content().getByTestId('auth-mode-selector'),
    scriptIntro: () =>
      content().getByText(
        'Write pre and post-request scripts that will run before and after any request in this collection is sent.'
      ),
    testsIntro: () =>
      content().getByText('These tests will run any time a request in this collection is sent.'),
    protobufProtoFilesSection: () => content().getByTestId('protobuf-proto-files-section'),
    proxyIntro: () => content().getByText('Configure proxy settings for this collection.'),
    clientCertSaveBtn: () => content().getByTestId('client-cert-save-btn')
  };
};

const buildLocators = (page: Page) => ({
  actions: buildItemActionLocators(page),
  dropdown: buildDropdownLocators(page),
  paneTabs: buildPaneTabsLocators(page),
  presets: buildCollectionPresetsLocators(page),
  sidebar: buildSidebarLocators(page),
  tabs: buildRequestTabsLocators(page)
});

const COLLECTION_SETTINGS_SECTIONS = ['presets', 'proxy', 'clientcert', 'http', 'graphql'];

/**
 * Open a collection's settings tab by clicking on it in the sidebar
 * @param page - The page object
 * @param collectionName - The name of the collection
 * @param options - Optional settings (persist: double-click to make tab permanent)
 * @returns void
 */
export const openCollectionSettings = async (page: Page, collectionName: string, { persist = false } = {}) => {
  await test.step(`Open collection settings for "${collectionName}"`, async () => {
    await revealCollectionsTop(page);
    const locators = buildLocators(page);
    const collection = locators.sidebar.collection(collectionName);
    if (!persist) {
      await collection.click();
    } else {
      await collection.dblclick();
    }
  });
};

/**
 * Select a tab in the collection settings pane
 * @param page - The page object
 * @param tabName - The tab name key (e.g. 'auth', 'headers', 'overview', 'script', 'vars'), or a
 *   Settings section ('presets', 'proxy', 'clientCert', 'http'), which opens the Settings tab first
 * @returns void
 */
export const selectCollectionPaneTab = async (page: Page, tabName: string) => {
  await test.step(`Select collection pane tab "${tabName}"`, async () => {
    const locators = buildLocators(page);
    const key = tabName.toLowerCase() === 'clientcert' ? 'clientCert' : tabName.toLowerCase();
    if (COLLECTION_SETTINGS_SECTIONS.includes(tabName.toLowerCase())) {
      // Presets, Proxy, Client certificates, HTTP and GraphQL live in the Settings tab's sidebar
      const settingsTab = locators.paneTabs.collectionSettingsTab('settings');
      await settingsTab.click();
      await expect(settingsTab).toContainClass('active');
    }
    const tab = locators.paneTabs.collectionSettingsTab(key);
    await tab.click();
    await expect(tab).toContainClass('active');
  });
};

/**
 * Set the collection's HTTP version (Settings > HTTP) and save it.
 * @param page - The page object
 * @param collectionName - The name of the collection
 * @param label - The option label ('Inherit', 'Auto', 'HTTP/1.1' or 'HTTP/2')
 */
export const setCollectionHttpVersion = async (page: Page, collectionName: string, label: string) => {
  await test.step(`Set the collection HTTP version to ${label}`, async () => {
    const http = buildCollectionHttpLocators(page);
    const tabs = buildRequestTabsLocators(page);
    await openCollectionSettings(page, collectionName);
    await selectCollectionPaneTab(page, 'http');
    await http.versionTrigger().click();
    await http.versionOption(label).click();
    await expect(http.versionTrigger()).toContainText(label);
    await http.saveBtn().click();
    await expect(tabs.tabDraftIndicator(tabs.collectionSettingsTab())).toBeHidden();
  });
};

/**
 * Set the collection's default request type preset and save it
 * @param page - The page object
 * @param collectionName - The name of the collection
 * @param requestType - The preset request type to select
 * @returns void
 */
export const setRequestTypePreset = async (page: Page, collectionName: string, requestType: PresetRequestType) => {
  await test.step(`Set the default request type preset to "${requestType}"`, async () => {
    const locators = buildLocators(page);

    await openCollectionSettings(page, collectionName);
    await selectCollectionPaneTab(page, 'presets');
    await locators.presets.requestType(requestType).check();
    await expect(locators.presets.requestType(requestType)).toBeChecked();

    await locators.presets.saveBtn().click();

    // the settings tab keeps a draft indicator until the presets are persisted
    await expect(locators.tabs.tabDraftIndicator(locators.tabs.collectionSettingsTab())).toBeHidden();
  });
};

/**
 * Set the Base URL preset for a collection.
 * New requests created in the collection inherit this as their starting URL.
 * @param page - The page object
 * @param collectionName - The name of the collection
 * @param requestUrl - The Base URL to save as the preset
 * @returns void
 */
export const setRequestUrlPreset = async (page: Page, collectionName: string, requestUrl: string) => {
  await test.step(`Set the Base URL preset to "${requestUrl}"`, async () => {
    const locators = buildLocators(page);

    await openCollectionSettings(page, collectionName);
    await selectCollectionPaneTab(page, 'presets');

    const urlInput = locators.presets.requestUrl();
    await urlInput.waitFor({ state: 'visible' });
    await urlInput.fill(requestUrl);
    await locators.presets.saveBtn().click();

    await locators.tabs.tabDraftIndicator(locators.tabs.collectionSettingsTab()).waitFor({ state: 'hidden' });
  });
};

/**
 * Select a sub-tab in the collection script pane (Pre Request or Post Response)
 * @param page - The page object
 * @param tabName - 'pre-request' or 'post-response'
 * @returns void
 */
export const selectCollectionScriptPaneTab = async (page: Page, tabName: 'pre-request' | 'post-response') => {
  await test.step(`Select collection script pane tab "${tabName}"`, async () => {
    const locators = buildLocators(page);
    const tab = locators.paneTabs.tabTrigger(tabName);
    await tab.click();
    await expect(tab).toContainClass('active');
  });
};

/**
 * Focus the collection settings tab in the tab bar after restore
 * @param page - The page object
 * @param options - Optional timeout in milliseconds
 * @returns void
 */
export const focusCollectionSettingsTab = async (page: Page, { timeout = 10000 } = {}) => {
  await test.step('Focus collection settings tab', async () => {
    const locators = buildLocators(page);
    const tab = locators.tabs.collectionSettingsTab();
    await expect(tab).toBeVisible({ timeout });
    await tab.click({ force: true });
  });
};

export const closeCollectionSettingsTab = async (page: Page) => {
  await test.step('Close the collection settings tab', async () => {
    const locators = buildLocators(page);
    const tab = locators.tabs.collectionSettingsTab();
    await tab.hover();
    await locators.tabs.closeTabIcon(tab).click();
    await expect(tab).toHaveCount(0);
  });
};

/**
 * Add a script to a collection's Settings → Script tab.
 * @param page - The page object
 * @param collectionName - The collection to target
 * @param phase - Which phase to write: 'pre-request' or 'post-response'
 * @param content - The script content to add
 */
export const addCollectionScript = async (
  page: Page,
  collectionName: string,
  phase: 'pre-request' | 'post-response',
  content: string
) => {
  await test.step(`Add ${phase} script on collection "${collectionName}"`, async () => {
    const locators = buildLocators(page);
    await locators.sidebar.collection(collectionName).hover();
    await locators.actions.collectionActions(collectionName).click();
    await locators.dropdown.item('Settings').click();
    await locators.paneTabs.collectionSettingsTab('script').click();
    await locators.paneTabs.tabTrigger(phase).click();
    await editCodeMirrorEditor(page, `collection-${phase}-script-editor`, content);
    const saveShortcut = process.platform === 'darwin' ? 'Meta+s' : 'Control+s';
    await page.keyboard.press(saveShortcut);
    await page.waitForTimeout(400);
  });
};

export type SandboxMode = 'safe' | 'developer';

/**
 * Builds locators for sandbox mode settings
 * @param page - The Playwright page object
 * @returns Object with locators for sandbox elements
 */
export const buildSandboxLocators = (page: Page) => ({
  sandboxModeSelector: () => page.getByTestId('sandbox-mode-selector'),
  safeModeRadio: () => page.getByTestId('sandbox-mode-safe'),
  developerModeRadio: () => page.getByTestId('sandbox-mode-developer'),
  jsSandboxHeading: () => page.getByText('JavaScript Sandbox'),
  saveButton: () => page.getByRole('button', { name: 'Save' })
});
