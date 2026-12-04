import { test, expect } from '../../../../playwright';
import {
  buildCommonLocators,
  closeDevToolsConsole,
  openDevTools,
  openRequest,
  sendRequest
} from '../../../../pages';

const COLLECTION_NAME = 'method-status-url';

test.describe('DevTools Network method, status, and URL logging', () => {
  test(
    'TC-679: Verify that logging of request method, Status and URL in dev tools network tab',
    { tag: '@sanity' },
    async ({ pageWithUserData: page }) => {
      const { devtools } = buildCommonLocators(page);

      await openDevTools(page);
      await devtools.networkTab().click();
      await expect(devtools.networkTab()).toHaveClass(/active/);

      await openRequest(page, COLLECTION_NAME, 'get-ping');
      await sendRequest(page, 200);

      await test.step('Verify GET method, status, and URL in Network tab', async () => {
        const row = devtools.networkRow('GET', '/ping');
        await expect(row).toBeVisible();
        await expect(devtools.networkRowMethod(row)).toHaveText('GET');
        await expect(devtools.networkRowStatus(row)).toHaveText('200');
        await expect(devtools.networkRowDomain(row)).toHaveText('localhost');
        await expect(devtools.networkRowPath(row)).toHaveText('/ping');
      });

      await openRequest(page, COLLECTION_NAME, 'post-echo');
      await sendRequest(page, 200);

      await test.step('Verify POST method, status, and URL in Network tab', async () => {
        const row = devtools.networkRow('POST', '/api/echo/everything');
        await expect(row).toBeVisible();
        await expect(devtools.networkRowMethod(row)).toHaveText('POST');
        await expect(devtools.networkRowStatus(row)).toHaveText('200');
        await expect(devtools.networkRowDomain(row)).toHaveText('localhost');
        await expect(devtools.networkRowPath(row)).toHaveText('/api/echo/everything');
      });

      await closeDevToolsConsole(page);
    }
  );
});
