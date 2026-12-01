import { Locator, Page, test } from '../../playwright';
import { buildSidebarLocators } from './collection-tree';

/** Locators for the sidebar search results and the search index size in Preferences > Cache. */
export const buildSearchLocators = (page: Page) => ({
  indexingLoader: () => page.getByTestId('sidebar-search-indexing'),
  allItemRows: () => page.getByTestId('sidebar-collection-item-row'),
  itemNames: () => page.getByTestId('sidebar-collection-item-row').locator('.item-name'),
  // item rows that are requests: folders carry a chevron
  requestRows: () => page.getByTestId('sidebar-collection-item-row').filter({ hasNot: page.getByTestId('folder-chevron') }),
  searchIndexSize: () => page.getByTestId('cache-item-search-index').getByTestId('search-index-size'),
  clearSearchCacheButton: () => page.getByTestId('cache-item-search-index').getByRole('button', { name: 'Clear search cache' })
});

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

export type RowSample = { at: number; rowCount: number; hasItem: boolean; collection: string };

/**
 * Polls the rows React hands to the sidebar's Virtuoso list, read off the scroller's fiber, along
 * with the collection's mount state from the Redux store. Unlike screenshots, this sees a committed
 * render even if no frame was painted from it. Only changes are kept; rowCount is -1 when the list
 * isn't mounted at all.
 */
export const startRowPoller = (scroller: Locator, itemName: string, collectionName: string) => scroller.evaluate((el, { name, collectionName }) => {
  const testId = el.getAttribute('data-testid');
  const readFibers = () => {
    const found = { rows: null, store: null };
    const node = document.querySelector(`[data-testid="${testId}"]`);
    if (!node) return found;
    const fiberKey = Object.keys(node).find((key) => key.startsWith('__reactFiber$'));
    for (let fiber = node[fiberKey]; fiber && !found.store; fiber = fiber.return) {
      const props = fiber.memoizedProps;
      if (!found.rows && Array.isArray(props?.data) && props.itemContent) found.rows = props.data;
      if (props?.store?.getState) found.store = props.store;
    }
    return found;
  };
  const countItems = (items = []) => items.reduce((count, item) => count + 1 + countItems(item.items), 0);
  const describeCollection = (store) => {
    const collection = store?.getState().collections.collections.find((c) => c.name === collectionName);
    if (!collection) return 'none';
    return `${collection.mountStatus} loading=${Boolean(collection.isLoading)} items=${countItems(collection.items)}`;
  };

  const samples: RowSample[] = [];
  const start = performance.now();
  let last = '';
  // Chromium clamps repeating timers to ~4ms, so this samples every 4ms rather than every 2ms
  const timer = setInterval(() => {
    const { rows, store } = readFibers();
    const sample = {
      at: Math.round(performance.now() - start),
      rowCount: rows ? rows.length : -1,
      hasItem: Boolean(rows?.some((row) => row.kind === 'request' && row.sortName === name)),
      collection: describeCollection(store)
    };
    const signature = `${sample.rowCount}:${sample.hasItem}:${sample.collection}`;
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
