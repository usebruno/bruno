import { test, expect } from '../../../../playwright';
import { buildCommonLocators, closeAllOpenTabs } from '../../../../pages';
import {
  closeDevToolsConsole,
  openNetworkTab,
  sendRequestsToClearedNetworkTab,
  sortNetworkColumn
} from '../../../../pages/app-shell/devtools';

const COLLECTION_NAME = 'network-requests';
const REQUESTS = [{ name: 'get-ping' }, { name: 'post-echo' }, { name: 'delete-echo' }];

test.describe('DevTools Network tab sorting', () => {
  test.beforeEach(async ({ pageWithUserData: page }) => {
    await sendRequestsToClearedNetworkTab(page, COLLECTION_NAME, REQUESTS);
  });

  test.afterEach(async ({ pageWithUserData: page }) => {
    await closeDevToolsConsole(page);
    await closeAllOpenTabs(page);
  });

  test('TC-3059: Verify the overall Sort is persisted when closing and reopening the DevTools', { tag: '@sanity' }, async ({ pageWithUserData: page }) => {
    const { devtools } = buildCommonLocators(page);
    const methodCells = devtools.networkRowCells('method');

    await sortNetworkColumn(page, 'time', 'desc');

    await test.step('Verify that the requests are listed from newest to oldest', async () => {
      await expect(methodCells).toHaveText(['DELETE', 'POST', 'GET']);
    });

    await test.step('Close DevTools', async () => {
      await closeDevToolsConsole(page);
    });

    await test.step('Verify that the DevTools panel is closed', async () => {
      await expect(devtools.header()).toBeHidden();
    });

    await openNetworkTab(page);

    await test.step('Verify that the Time column is still sorted in descending order', async () => {
      await expect(devtools.networkSortIcon('time', 'desc')).toBeVisible();
      await expect(methodCells).toHaveText(['DELETE', 'POST', 'GET']);
    });
  });

  test('TC-3065: Verify Sorting in one of the column changes the data with respect to other columns also', { tag: '@sanity' }, async ({ pageWithUserData: page }) => {
    const { devtools } = buildCommonLocators(page);
    const methodCells = devtools.networkRowCells('method');
    const pathCells = devtools.networkRowCells('path');

    await sortNetworkColumn(page, 'method', 'asc');

    await test.step('Verify that every row keeps its own path when sorted by method', async () => {
      await expect(methodCells).toHaveText(['DELETE', 'GET', 'POST']);
      await expect(pathCells).toHaveText(['/api/echo/everything', '/ping', '/api/echo/everything']);
    });

    await sortNetworkColumn(page, 'path', 'asc');

    await test.step('Verify that every row keeps its own method when sorted by path', async () => {
      await expect(pathCells).toHaveText(['/api/echo/everything', '/api/echo/everything', '/ping']);
      await expect(methodCells).toHaveText(['POST', 'DELETE', 'GET']);
    });
  });
});
