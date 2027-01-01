import { test, expect } from '../../../../playwright';
import { buildCommonLocators, closeAllOpenTabs } from '../../../../pages';
import {
  closeDevToolsConsole,
  readNetworkCellsOutOfBounds,
  sendRequestsToClearedNetworkTab
} from '../../../../pages/app-shell/devtools';
import { isScrollable, setWindowContentSize } from '../../../../utils';

const COLLECTION_NAME = 'network-requests';
const REQUEST_NAMES = ['get-ping', 'get-long-path', 'post-echo', 'put-echo', 'delete-echo', 'patch-echo'];
const SEND_ROUNDS = 3;
const SENT_REQUESTS = Array.from({ length: SEND_ROUNDS }, () => REQUEST_NAMES.map((name) => ({ name }))).flat();
const NARROW_WINDOW_SIZE = { width: 900, height: 600 };
const WIDE_WINDOW_SIZE = { width: 1400, height: 600 };

test.describe('DevTools Network tab table layout', () => {
  test.beforeEach(async ({ pageWithUserData: page }) => {
    await sendRequestsToClearedNetworkTab(page, COLLECTION_NAME, SENT_REQUESTS);
  });

  test.afterEach(async ({ pageWithUserData: page }) => {
    await closeDevToolsConsole(page);
    await closeAllOpenTabs(page);
  });

  test('TC-3066: Verify data in every column remains within the visible border when table content becomes scrollable', { tag: '@sanity' }, async ({ pageWithUserData: page, reuseOrLaunchElectronApp }, testInfo) => {
    const { devtools } = buildCommonLocators(page);
    const app = await reuseOrLaunchElectronApp({ testFile: testInfo.file });
    const lastRow = devtools.networkRows().last();

    await test.step('Verify that the Network tab shows every data column', async () => {
      await expect(devtools.networkHeaders()).toHaveText(['Method', 'Status', 'Domain', 'Path', 'Time', 'Duration', 'Size']);
    });

    await test.step('Verify that the request list is scrollable and every cell stays inside its column', async () => {
      await expect(devtools.networkRows()).toHaveCount(SENT_REQUESTS.length);
      expect(await isScrollable(devtools.networkRequestsList())).toBe(true);
      await expect.poll(() => readNetworkCellsOutOfBounds(page)).toEqual([]);
    });

    await test.step('Scroll to the last request', async () => {
      await lastRow.scrollIntoViewIfNeeded();
    });

    await test.step('Verify that the last request is in view and every cell stays inside its column', async () => {
      await expect(lastRow).toBeInViewport();
      await expect.poll(() => readNetworkCellsOutOfBounds(page)).toEqual([]);
    });

    for (const windowSize of [NARROW_WINDOW_SIZE, WIDE_WINDOW_SIZE]) {
      await test.step(`Resize the window to ${windowSize.width}px wide`, async () => {
        await setWindowContentSize(app, page, windowSize);
      });

      await test.step(`Verify that every cell stays inside its column at ${windowSize.width}px wide`, async () => {
        await expect.poll(() => readNetworkCellsOutOfBounds(page)).toEqual([]);
      });
    }
  });
});
