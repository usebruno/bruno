import { test, expect, closeElectronApp } from '../../../../playwright';
import { buildCommonLocators, clearSearchIndex, waitForCollectionSpinner, buildRequestLocators, buildSidebarLocators } from '../../../../pages';
import {
  waitForReadyPage
} from '../../../../utils';
import { buildSearchLocators } from '../../../../pages/sidebar/search';
import { buildPressureCollections, PRESSURE_CACHE_MODES, writePreferences } from '../helpers';

const SEARCH_RESULT_TIMEOUT_MS = 30_000;
const MOUNT_TIMEOUT_MS = 180_000;

for (const cacheMode of PRESSURE_CACHE_MODES) {
  test(`[${cacheMode.label}] selecting a search result in another collection while the first one mounts opens both`, async ({ launchElectronApp, createTmpDir }) => {
    test.setTimeout(420_000);
    const tag = cacheMode.tag;
    const root = await createTmpDir(`search-select-while-mounting-${tag}`);
    const [collectionA, collectionB] = buildPressureCollections(root, cacheMode.requestCount);

    const userDataPath = await createTmpDir(`search-select-while-mounting-user-${tag}`);
    writePreferences(userDataPath, [collectionA, collectionB], cacheMode.enabled);

    const app = await launchElectronApp({ userDataPath });
    const page = await waitForReadyPage(app);
    await clearSearchIndex(page);
    const sidebar = buildSidebarLocators(page);
    const searchInput = sidebar.searchInput();
    const urlLine = buildRequestLocators(page).urlLine();
    const activeTab = (name: string) => buildCommonLocators(page).tabs.activeRequestTab().filter({ hasText: name });

    try {
      await test.step('select a result in unmounted PressureA, which starts mounting it', async () => {
        await sidebar.searchToggle().click();
        await searchInput.fill('needle-alpha');
        await expect(sidebar.itemRowIn('PressureA', 'needle-alpha-unique')).toBeVisible({ timeout: SEARCH_RESULT_TIMEOUT_MS });
        const spinnerShown = waitForCollectionSpinner(page, 'PressureA', SEARCH_RESULT_TIMEOUT_MS);
        await sidebar.itemRowIn('PressureA', 'needle-alpha-unique').click();
        await spinnerShown;
        // The tab opens straight away and shows as loading while the collection is still mounting
        await expect(activeTab('needle-alpha-unique')).toBeVisible({ timeout: SEARCH_RESULT_TIMEOUT_MS });
      });

      await test.step('while PressureA mounts, search again and select a result in unmounted PressureB', async () => {
        await searchInput.fill('needle-bravo');
        await expect(sidebar.itemRowIn('PressureB', 'needle-bravo-unique')).toBeVisible({ timeout: SEARCH_RESULT_TIMEOUT_MS });
        await sidebar.itemRowIn('PressureB', 'needle-bravo-unique').click();
        await expect(activeTab('needle-bravo-unique')).toBeVisible();
      });

      await test.step('both collections mount and both selected requests open, the last one active', async () => {
        await searchInput.fill('');
        await expect(activeTab('needle-bravo-unique')).toBeVisible();
        // The loading panel has no URL; the real request pane does, so this proves PressureB mounted and the tab resolved.
        await expect(urlLine).toContainText('https://needle-bravo.unique.example/resource', { timeout: MOUNT_TIMEOUT_MS });

        // Search results always render, so select PressureA's earlier-opened request from there.
        await searchInput.fill('needle-alpha');
        await sidebar.itemRowIn('PressureA', 'needle-alpha-unique').click();
        await expect(activeTab('needle-alpha-unique')).toBeVisible({ timeout: MOUNT_TIMEOUT_MS });
        await expect(urlLine).toContainText('https://needle-alpha.unique.example/resource', { timeout: MOUNT_TIMEOUT_MS });
      });

      await test.step('the search still filters across both mounted collections', async () => {
        await searchInput.fill('needle-');
        await expect(sidebar.itemRowIn('PressureA', 'needle-alpha-unique')).toBeVisible({ timeout: SEARCH_RESULT_TIMEOUT_MS });
        await expect(sidebar.itemRowIn('PressureB', 'needle-bravo-unique')).toBeVisible({ timeout: SEARCH_RESULT_TIMEOUT_MS });
        await expect(buildSearchLocators(page).allItemRows()).toHaveCount(2);
      });
    } finally {
      await closeElectronApp(app);
    }
  });
}

for (const cacheMode of PRESSURE_CACHE_MODES) {
  test(`[${cacheMode.label}] search result tabs in the same collection follow preview-tab rules while it mounts`, async ({ launchElectronApp, createTmpDir }) => {
    test.setTimeout(420_000);
    const tag = cacheMode.tag;
    const root = await createTmpDir(`search-select-same-collection-${tag}`);
    const [collectionA] = buildPressureCollections(root, cacheMode.requestCount);

    const userDataPath = await createTmpDir(`search-select-same-collection-user-${tag}`);
    writePreferences(userDataPath, [collectionA], cacheMode.enabled);

    const app = await launchElectronApp({ userDataPath });
    const page = await waitForReadyPage(app);
    await clearSearchIndex(page);
    const sidebar = buildSidebarLocators(page);
    const { tabs } = buildCommonLocators(page);
    const urlLine = buildRequestLocators(page).urlLine();

    try {
      await sidebar.searchToggle().click();
      await sidebar.searchInput().fill('needle-alpha');
      await expect(sidebar.itemRowIn('PressureA', 'needle-alpha-unique')).toBeVisible({ timeout: SEARCH_RESULT_TIMEOUT_MS });

      await test.step('a second single click replaces the first preview tab, as it does once mounted', async () => {
        await sidebar.itemRowIn('PressureA', 'needle-alpha-unique').click();
        await expect(tabs.requestTab('needle-alpha-unique')).toBeVisible({ timeout: SEARCH_RESULT_TIMEOUT_MS });

        await sidebar.searchInput().fill('request-1');
        const second = sidebar.itemRowIn('PressureA', 'request-1').first();
        await expect(second).toBeVisible({ timeout: SEARCH_RESULT_TIMEOUT_MS });
        await second.click();
        await expect(tabs.requestTab('request-1')).toBeVisible();
        await expect(tabs.requestTab('needle-alpha-unique')).toHaveCount(0);
      });

      await test.step('only a double-clicked tab stays when another result is opened', async () => {
        await sidebar.itemRowIn('PressureA', 'request-1').first().dblclick();
        await sidebar.searchInput().fill('needle-alpha');
        await sidebar.itemRowIn('PressureA', 'needle-alpha-unique').click();
        await expect(tabs.requestTab('request-1')).toBeVisible();
        await expect(tabs.requestTab('needle-alpha-unique')).toBeVisible();
        await expect(urlLine).toContainText('https://needle-alpha.unique.example/resource', { timeout: MOUNT_TIMEOUT_MS });
      });
    } finally {
      await closeElectronApp(app);
    }
  });
}

for (const cacheMode of PRESSURE_CACHE_MODES) {
  test(`[${cacheMode.label}] a search result opened while its collection mounts shows a loader, never "Request not found"`, async ({ launchElectronApp, createTmpDir }) => {
    test.setTimeout(420_000);
    const tag = cacheMode.tag;
    const root = await createTmpDir(`search-loader-while-mounting-${tag}`);
    const [collectionA] = buildPressureCollections(root, cacheMode.requestCount);

    const userDataPath = await createTmpDir(`search-loader-while-mounting-user-${tag}`);
    writePreferences(userDataPath, [collectionA], cacheMode.enabled);

    const app = await launchElectronApp({ userDataPath });
    const page = await waitForReadyPage(app);
    await clearSearchIndex(page);
    const sidebar = buildSidebarLocators(page);
    const loader = page.getByTestId('request-tab-panel-loading');

    try {
      await sidebar.searchToggle().click();
      await sidebar.searchInput().fill('needle-alpha');
      await expect(sidebar.itemRowIn('PressureA', 'needle-alpha-unique')).toBeVisible({ timeout: SEARCH_RESULT_TIMEOUT_MS });

      // The loader can be on screen for less than a polling interval, so record every DOM mutation
      // from the click onwards instead of asserting on a single snapshot.
      await page.evaluate(() => {
        const seen = { loader: false, notFound: false };
        const check = () => {
          if (document.querySelector('[data-testid="request-tab-panel-loading"]')) seen.loader = true;
          if (document.body.textContent?.includes('Request no longer exists')) seen.notFound = true;
        };
        new MutationObserver(check).observe(document.body, { childList: true, subtree: true, characterData: true });
        (window as any).__panelSeen = seen;
      });
      await sidebar.itemRowIn('PressureA', 'needle-alpha-unique').click();

      await test.step('the request opens once the collection has mounted', async () => {
        await expect(buildRequestLocators(page).urlLine()).toContainText('https://needle-alpha.unique.example/resource', { timeout: MOUNT_TIMEOUT_MS });
        await expect(loader).toHaveCount(0);
      });

      await test.step('the loader was shown while mounting, and "Request not found" never was', async () => {
        const seen = await page.evaluate(() => (window as any).__panelSeen);
        expect(seen.notFound).toBe(false);
        expect(seen.loader).toBe(true);
      });
    } finally {
      await closeElectronApp(app);
    }
  });
}
