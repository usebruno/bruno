import { Locator, Page, expect, test } from '../../playwright';
import { buildSidebarLocators } from './collection-tree';

/** Locators for the sidebar search results and the search index size in Preferences > Cache. */
export const buildSearchLocators = (page: Page) => ({
  indexingLoader: () => page.getByTestId('sidebar-search-indexing'),
  allItemRows: () => page.getByTestId('sidebar-collection-item-row'),
  itemNames: () => page.getByTestId('sidebar-collection-item-row').locator('.item-name'),
  // item rows that are requests: folders carry a chevron
  requestRows: () => page.getByTestId('sidebar-collection-item-row').filter({ hasNot: page.getByTestId('folder-chevron') }),
  tooltip: (text: string) => page.locator('.react-tooltip').filter({ hasText: text }),
  highlightedMatch: (row: Locator) => row.locator('.search-match'),
  searchIndexSize: () => page.getByTestId('cache-item-search-index').getByTestId('search-index-size'),
  clearSearchCacheButton: () => page.getByTestId('cache-item-search-index').getByRole('button', { name: 'Clear search cache' })
});

export const hoverUntilTooltip = async (page: Page, row: Locator, trigger: Locator, text: string) => {
  await test.step(`Hover until the tooltip "${text}" shows`, async () => {
    const tooltip = buildSearchLocators(page).tooltip(text);
    await expect(async () => {
      await page.mouse.move(0, 0);
      await row.hover();
      await trigger.hover();
      await expect(tooltip).toBeVisible({ timeout: 1000 });
    }).toPass({ timeout: 15_000 });
  });
};

/**
 * Fires the mount IPC for each collection without waiting for it, so a spec can search while the
 * mount is still in flight.
 */
export const startMountingCollections = async (
  page: Page,
  collections: { name: string; pathname: string }[],
  fileCacheEnabled: boolean
) => {
  await test.step(`Start mounting ${collections.map((c) => c.name).join(', ')}`, async () => {
    const channel = fileCacheEnabled ? 'renderer:mount-collection-v2' : 'renderer:mount-collection';
    const mounts = [];
    for (const collection of collections) {
      const uid = await buildSidebarLocators(page)
        .collectionRow(collection.name)
        .evaluate((el) => el.closest('[data-collection-uid]')?.getAttribute('data-collection-uid'));
      if (!uid) throw new Error(`Missing collection uid for ${collection.name}`);
      mounts.push({
        collectionUid: uid,
        collectionPathname: collection.pathname,
        brunoConfig: { name: collection.name, type: 'collection', ignore: ['node_modules', '.git'] }
      });
    }
    await page.evaluate(async ({ channel: mountChannel, mounts: payload }) => {
      payload.forEach((mount) => window.ipcRenderer.invoke(mountChannel, mount));
    }, { channel, mounts });
  });
};

export type RowSample = {
  at: number;
  /** Visible request/folder rows currently in the DOM under the scroller. -1 when the scroller is gone. */
  renderedCount: number;
  /** True when the named item's `.item-name` is present in a rendered sidebar row. */
  hasItem: boolean;
  collection: string;
};

/**
 * Polls whether a named item stays rendered in the sidebar during a mount transition.
 * Uses the DOM under the scroller (not Virtuoso's props.data), so a blanked list fails even when
 * the virtualizer still holds the row in memory. Mount status comes from the Redux store via the
 * scroller fiber, for the attached sample log only.
 */
export const startRowPoller = (scroller: Locator, itemName: string, collectionName: string) => scroller.evaluate((el, { name, collectionName }) => {
  const testId = el.getAttribute('data-testid');
  const readStore = () => {
    const node = document.querySelector(`[data-testid="${testId}"]`);
    if (!node) return null;
    const fiberKey = Object.keys(node).find((key) => key.startsWith('__reactFiber$'));
    for (let fiber = node[fiberKey]; fiber; fiber = fiber.return) {
      if (fiber.memoizedProps?.store?.getState) return fiber.memoizedProps.store;
    }
    return null;
  };
  const countItems = (items = []) => items.reduce((count, item) => count + 1 + countItems(item.items), 0);
  const describeCollection = (store) => {
    const collection = store?.getState().collections.collections.find((c) => c.name === collectionName);
    if (!collection) return 'none';
    return `${collection.mountStatus} loading=${Boolean(collection.isLoading)} items=${countItems(collection.items)}`;
  };
  const readRendered = () => {
    const node = document.querySelector(`[data-testid="${testId}"]`);
    if (!node) return { renderedCount: -1, hasItem: false };
    const names = [...node.querySelectorAll('[data-testid="sidebar-collection-item-row"] .item-name')]
      .map((item) => item.textContent?.trim() ?? '');
    return {
      renderedCount: names.length,
      hasItem: names.includes(name)
    };
  };

  const samples: RowSample[] = [];
  const start = performance.now();
  let last = '';
  // Chromium clamps repeating timers to ~4ms, so this samples every 4ms rather than every 2ms
  const timer = setInterval(() => {
    const rendered = readRendered();
    const sample = {
      at: Math.round(performance.now() - start),
      renderedCount: rendered.renderedCount,
      hasItem: rendered.hasItem,
      collection: describeCollection(readStore())
    };
    const signature = `${sample.renderedCount}:${sample.hasItem}:${sample.collection}`;
    if (signature !== last) samples.push(sample);
    last = signature;
  }, 2);
  (window as any).__stopRowPoller = () => {
    clearInterval(timer);
    return samples;
  };
}, { name: itemName, collectionName });

export const stopRowPoller = (page: Page): Promise<RowSample[]> => page.evaluate(() => (window as any).__stopRowPoller());

const REQUEST_TAB_PANEL_LOADING_TEST_ID = 'request-tab-panel-loading';
const REQUEST_NOT_FOUND_MESSAGE = 'Request no longer exists';

export type RequestTabPanelSeen = { loader: boolean; notFound: boolean };

/**
 * Tracks whether the request-tab loading panel or "Request not found" UI appeared at any point.
 * Uses a MutationObserver because the loader can flash for less than one Playwright poll interval.
 */
export const startRequestTabPanelSeenTracker = async (page: Page) => {
  await page.evaluate(({ loadingTestId, notFoundText }) => {
    const seen = { loader: false, notFound: false };
    const check = () => {
      if (document.querySelector(`[data-testid="${loadingTestId}"]`)) seen.loader = true;
      if (document.body.textContent?.includes(notFoundText)) seen.notFound = true;
    };
    check();
    new MutationObserver(check).observe(document.body, { childList: true, subtree: true, characterData: true });
    (window as any).__panelSeen = seen;
  }, { loadingTestId: REQUEST_TAB_PANEL_LOADING_TEST_ID, notFoundText: REQUEST_NOT_FOUND_MESSAGE });
};

export const readRequestTabPanelSeen = (page: Page): Promise<RequestTabPanelSeen> =>
  page.evaluate(() => (window as any).__panelSeen);
