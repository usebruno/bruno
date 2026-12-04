import { test, expect } from '../../../playwright';
import {
  buildCommonLocators,
  expandTimelineEntry,
  openCollection,
  openRequest,
  selectResponsePaneTab,
  sendRequest
} from '../../../pages';
import { closeDevToolsConsole, openNetworkTab } from '../../../pages/app-shell/devtools';

test('clears Network and Response Timeline independently', async ({ pageWithUserData: page }) => {
  const { devtools, timeline } = buildCommonLocators(page);

  await test.step('Send a request and open its Network details', async () => {
    await openCollection(page, 'network-log-scroll');
    await openRequest(page, 'network-log-scroll', 'network-log-scroll');
    await sendRequest(page, 200);
    await openNetworkTab(page);
    await devtools.networkRows().first().click();
    await expect(devtools.requestHeadersTable()).toBeVisible();
  });

  await test.step('Clear Network and reopen the stored exchange in Response Timeline', async () => {
    await devtools.clearNetworkLogs().click();
    await expect(devtools.networkRows()).toHaveCount(0);
    await expect(devtools.networkEmpty()).toBeVisible();
    await expect(devtools.detailsPanel()).toBeHidden();
    await expect(devtools.clearNetworkLogs()).toBeDisabled();
    await closeDevToolsConsole(page);
    await selectResponsePaneTab(page, 'Timeline');
    await expect(timeline.entries()).toHaveCount(1);
    const entry = timeline.entries().first();
    await expandTimelineEntry(page, entry);
    await expect(timeline.entryNetworkTab(entry)).toBeVisible();
  });

  await test.step('Clear Response Timeline without losing a new Network entry', async () => {
    await sendRequest(page, 200);
    await expect(timeline.entries()).toHaveCount(2);
    await timeline.clearButton().click();
    await expect(timeline.entries()).toHaveCount(0);
    await openNetworkTab(page);
    await expect(devtools.networkRows()).toHaveCount(1);
    await devtools.networkRows().first().click();
    await expect(devtools.requestHeadersTable()).toBeVisible();
  });
});
