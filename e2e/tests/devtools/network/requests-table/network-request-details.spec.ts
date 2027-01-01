import { test, expect } from '../../../../playwright';
import { buildCommonLocators, closeAllOpenTabs } from '../../../../pages';
import {
  closeDevToolsConsole,
  openNetworkTab,
  resizeRequestDetailsPanel,
  sendRequestsToClearedNetworkTab
} from '../../../../pages/app-shell/devtools';

const COLLECTION_NAME = 'network-requests';
const REQUESTS = [{ name: 'get-ping' }, { name: 'post-echo' }];
const PING_PATH = '/ping';
const ECHO_PATH = '/api/echo/everything';

test.describe('DevTools Network tab request details', () => {
  test.beforeEach(async ({ pageWithUserData: page }) => {
    await sendRequestsToClearedNetworkTab(page, COLLECTION_NAME, REQUESTS);
  });

  test.afterEach(async ({ pageWithUserData: page }) => {
    await closeDevToolsConsole(page);
    await closeAllOpenTabs(page);
  });

  test('TC-3061: Verify that clicking on any request entry displays the corresponding Request Details pane on the right side of the screen', { tag: '@sanity' }, async ({ pageWithUserData: page }) => {
    const { devtools } = buildCommonLocators(page);

    await test.step('Click the GET request entry', async () => {
      await devtools.networkRowByPath(PING_PATH).click();
    });

    await test.step('Verify that the Request Details pane opens to the right of the request list with the GET request details', async () => {
      await expect(devtools.requestDetailsUrl()).toHaveText(`http://localhost:8081${PING_PATH}`);
      await expect(devtools.requestDetailsMethod()).toHaveText('GET');

      await expect
        .poll(async () => {
          const list = await devtools.networkRequestsList().boundingBox();
          const panel = await devtools.detailsPanel().boundingBox();
          return list && panel ? panel.x - (list.x + list.width) : null;
        }, { message: 'Distance from the right edge of the request list to the left edge of the Request Details pane' })
        .toBeGreaterThanOrEqual(0);
    });

    await test.step('Click the POST request entry', async () => {
      await devtools.networkRowByPath(ECHO_PATH).click();
    });

    await test.step('Verify that the Request Details pane shows the POST request details', async () => {
      await expect(devtools.requestDetailsUrl()).toHaveText(`http://localhost:8081${ECHO_PATH}`);
      await expect(devtools.requestDetailsMethod()).toHaveText('POST');
    });
  });

  test('TC-3062: Verify that the width resizing works as expected in the Request Details tab', { tag: '@sanity' }, async ({ pageWithUserData: page }) => {
    const { devtools } = buildCommonLocators(page);
    const detailsPanel = devtools.detailsPanel();
    const resizedWidth = 520;

    await test.step('Click a request entry to open the Request Details pane', async () => {
      await devtools.networkRowByPath(PING_PATH).click();
    });

    await resizeRequestDetailsPanel(page, resizedWidth);

    await test.step('Verify that the Request Details pane has the dragged width', async () => {
      await expect.poll(async () => (await detailsPanel.boundingBox())?.width).toBeCloseTo(resizedWidth, -1);
    });

    await test.step('Switch to the Console tab and back to the Network tab', async () => {
      await devtools.consoleTab().click();
      await devtools.networkTab().click();
    });

    await test.step('Verify that the Request Details pane keeps the dragged width', async () => {
      await expect.poll(async () => (await detailsPanel.boundingBox())?.width).toBeCloseTo(resizedWidth, -1);
    });
  });

  test('TC-3063: Verify the width resizing in the Request details persist when opening and closing the Devtools', { tag: '@sanity' }, async ({ pageWithUserData: page }) => {
    const { devtools } = buildCommonLocators(page);
    const detailsPanel = devtools.detailsPanel();
    const resizedWidth = 600;

    await test.step('Click a request entry to open the Request Details pane', async () => {
      await devtools.networkRowByPath(PING_PATH).click();
    });

    await resizeRequestDetailsPanel(page, resizedWidth);

    await test.step('Verify that the Request Details pane has the dragged width', async () => {
      await expect.poll(async () => (await detailsPanel.boundingBox())?.width).toBeCloseTo(resizedWidth, -1);
    });

    await test.step('Close DevTools', async () => {
      await closeDevToolsConsole(page);
    });

    await test.step('Verify that the DevTools panel is closed', async () => {
      await expect(devtools.header()).toBeHidden();
    });

    await openNetworkTab(page);

    await test.step('Verify that the Request Details pane keeps the dragged width', async () => {
      await expect.poll(async () => (await detailsPanel.boundingBox())?.width).toBeCloseTo(resizedWidth, -1);
    });
  });
});
