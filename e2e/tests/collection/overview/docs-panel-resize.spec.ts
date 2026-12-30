import { test, expect, Locator, Page } from '../../../playwright';
import { openCollectionSettings, selectCollectionPaneTab } from '../../../pages';
import { buildTitleBarLocators } from '../../../pages/app-shell/title-bar';
import { buildCollectionSettingsOverviewLocators } from '../../../pages/collection/overview';
import { buildWorkspaceOverviewLocators } from '../../../pages/workspace/workspace-overview';
import { dragDivider, getPaneWidths } from '../../../pages/shared-ui/split-pane';

const openCollectionOverview = async (page: Page) => {
  await openCollectionSettings(page, 'OverviewDocs');
  await selectCollectionPaneTab(page, 'overview');
};

const openWorkspaceOverview = async (page: Page) => {
  await buildTitleBarLocators(page).homeButton().click();
};

const verifyResize = async (dragbar: Locator, minLeftWidth: number) => {
  await expect(dragbar).toBeVisible();
  const initial = await getPaneWidths(dragbar);

  await test.step('Clicking the divider does not move it', async () => {
    await dragbar.click();
    expect(await getPaneWidths(dragbar)).toEqual(initial);
    await dragbar.dblclick();
    expect(await getPaneWidths(dragbar)).toEqual(initial);
  });

  await test.step('Dragging resizes both panels', async () => {
    await dragDivider(dragbar, 60);
    await expect.poll(async () => (await getPaneWidths(dragbar)).left).toBeGreaterThan(initial.left + 50);
    expect((await getPaneWidths(dragbar)).right).toBeLessThan(initial.right - 50);
  });

  await test.step('Double-click resets the panels', async () => {
    await dragbar.dblclick();
    await expect.poll(() => getPaneWidths(dragbar)).toEqual(initial);
  });

  await test.step('Panels keep a minimum width', async () => {
    await dragDivider(dragbar, -2000);
    await expect.poll(async () => (await getPaneWidths(dragbar)).left).toBe(minLeftWidth);
    await dragDivider(dragbar, 2000);
    await expect.poll(async () => (await getPaneWidths(dragbar)).left).toBeGreaterThan(minLeftWidth);
    await expect.poll(async () => (await getPaneWidths(dragbar)).right).toBe(320);
  });
};

test.describe('Docs panel resize', () => {
  test('Collection overview: docs panel can be resized', async ({ pageWithUserData: page }) => {
    await openCollectionOverview(page);
    await verifyResize(buildCollectionSettingsOverviewLocators(page).docsDragbar(), 240);
  });

  test('Workspace overview: docs panel can be resized', async ({ pageWithUserData: page }) => {
    await openWorkspaceOverview(page);
    await verifyResize(buildWorkspaceOverviewLocators(page).docsDragbar(), 320);
  });

  test('Resized widths are kept when switching tabs', async ({ pageWithUserData: page }) => {
    const collectionDragbar = buildCollectionSettingsOverviewLocators(page).docsDragbar();
    const workspaceDragbar = buildWorkspaceOverviewLocators(page).docsDragbar();

    await openCollectionOverview(page);
    await dragDivider(collectionDragbar, -2000);
    await expect.poll(async () => (await getPaneWidths(collectionDragbar)).left).toBe(240);

    await openWorkspaceOverview(page);
    await dragDivider(workspaceDragbar, -2000);
    await expect.poll(async () => (await getPaneWidths(workspaceDragbar)).left).toBe(320);

    await openCollectionOverview(page);
    await expect.poll(async () => (await getPaneWidths(collectionDragbar)).left).toBe(240);

    await openWorkspaceOverview(page);
    await expect.poll(async () => (await getPaneWidths(workspaceDragbar)).left).toBe(320);
  });
});
