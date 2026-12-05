import { test, expect } from '../../playwright';
import { buildCommonLocators, expandCollection, selectRequestPaneTab, selectResponsePaneTab } from '../../pages';
import { openNetworkTab } from '../../pages/app-shell/devtools';

test('records new sends on an open WebSocket after clearing Network', async ({ pageWithUserData: page }) => {
  const { devtools, sidebar, timeline, websocket } = buildCommonLocators(page);
  const echoes = websocket.incomingMessages().filter({ hasText: '"foo"' });

  await test.step('Open a connection and clear its Network row', async () => {
    await expandCollection(page, 'collection');
    await sidebar.itemRowIn('collection', 'ws-test-request').click();
    await selectRequestPaneTab(page, 'Message');
    await websocket.connectionControls.connect().click();
    await expect(websocket.connectionControls.disconnect()).toBeVisible();
    await openNetworkTab(page);
    await expect(devtools.networkRows()).toHaveCount(1);
    await devtools.clearNetworkRequests().click();
    await expect(devtools.networkRows()).toHaveCount(0);
    await expect(websocket.connectionControls.disconnect()).toBeVisible();
  });

  await test.step('Send from the message editor without reconnecting', async () => {
    await websocket.message.header(0).hover();
    await websocket.message.sendButton(0).click();
    await expect(echoes).toHaveCount(1);
    await expect(devtools.networkRows()).toHaveCount(1);
    await expect(devtools.networkRows().first()).toContainText('/ws');
  });

  await test.step('Clear both views and send from the request toolbar', async () => {
    await selectResponsePaneTab(page, 'Timeline');
    await expect(timeline.items()).toHaveCount(1);
    await timeline.clearButton().click();
    await expect(timeline.items()).toHaveCount(0);
    await expect(devtools.networkRows()).toHaveCount(1);
    await devtools.clearNetworkRequests().click();
    await expect(devtools.networkRows()).toHaveCount(0);

    await selectResponsePaneTab(page, 'Messages');
    await websocket.runButton().click();
    await expect(echoes).toHaveCount(2);
    await expect(devtools.networkRows()).toHaveCount(1);
    await expect(websocket.connectionControls.disconnect()).toBeVisible();
    await selectResponsePaneTab(page, 'Timeline');
    await expect(timeline.items()).toHaveCount(0);
  });

  await test.step('Clear the Timeline of a new connection and keep its Network row', async () => {
    await websocket.connectionControls.disconnect().click();
    await websocket.connectionControls.connect().click();
    await expect(websocket.connectionControls.disconnect()).toBeVisible();
    await expect(timeline.items()).toHaveCount(1);
    await expect(devtools.networkRows()).toHaveCount(2);
    await timeline.clearButton().click();
    await expect(timeline.items()).toHaveCount(0);
    await expect(devtools.networkRows()).toHaveCount(2);
  });
});
