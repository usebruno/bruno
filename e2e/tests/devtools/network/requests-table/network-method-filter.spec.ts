import { test, expect } from '../../../../playwright';
import { buildCommonLocators, closeAllOpenTabs } from '../../../../pages';
import {
  closeDevToolsConsole,
  openNetworkMethodFilter,
  sendRequestsToClearedNetworkTab,
  showAllNetworkMethods
} from '../../../../pages/app-shell/devtools';

const COLLECTION_NAME = 'network-requests';
const REQUESTS = [
  { method: 'GET', name: 'get-ping', expectedStatus: 200 },
  { method: 'POST', name: 'post-echo', expectedStatus: 200 },
  { method: 'PUT', name: 'put-echo', expectedStatus: 200 },
  { method: 'DELETE', name: 'delete-echo', expectedStatus: 200 },
  { method: 'PATCH', name: 'patch-echo', expectedStatus: 200 },
  { method: 'HEAD', name: 'head-echo', expectedStatus: 200 },
  { method: 'OPTIONS', name: 'options-echo', expectedStatus: 204 }
];
const METHODS = REQUESTS.map((request) => request.method);

test.describe('DevTools Network tab method filter', () => {
  test.beforeEach(async ({ pageWithUserData: page }) => {
    await sendRequestsToClearedNetworkTab(page, COLLECTION_NAME, REQUESTS);
  });

  test.afterEach(async ({ pageWithUserData: page }) => {
    await showAllNetworkMethods(page);
    await closeDevToolsConsole(page);
    await closeAllOpenTabs(page);
  });

  test('TC-3060: Verify that the "Filter by Method" option functions correctly for all available methods and their corresponding checkboxes', { tag: '@sanity' }, async ({ pageWithUserData: page }) => {
    const { devtools } = buildCommonLocators(page);
    const methodCells = devtools.networkRowCells('method');

    await test.step('Verify that a request of every method is listed', async () => {
      await expect(methodCells).toHaveText(METHODS);
    });

    await openNetworkMethodFilter(page);

    await test.step('Verify that the dropdown lists every HTTP method', async () => {
      for (const method of METHODS) {
        await expect(devtools.filterOption(method)).toBeVisible();
      }
    });

    await test.step('Hide every method', async () => {
      await devtools.filterToggleAll().click();
    });

    for (const method of METHODS) {
      await test.step(`Select only the ${method} method`, async () => {
        await devtools.filterCheckbox(method).check();
      });

      await test.step(`Verify that only ${method} requests are listed and the ${method} checkbox is checked`, async () => {
        await expect(devtools.filterCheckbox(method)).toBeChecked();
        await expect(methodCells).toHaveText([method]);
      });

      await test.step(`Deselect the ${method} method`, async () => {
        await devtools.filterCheckbox(method).uncheck();
      });
    }

    await test.step('Show every method, then deselect GET', async () => {
      await devtools.filterToggleAll().click();
      await devtools.filterCheckbox('GET').uncheck();
    });

    await test.step('Verify that requests of every method except GET are listed', async () => {
      await expect(methodCells).toHaveText(METHODS.filter((method) => method !== 'GET'));
    });
  });
});
