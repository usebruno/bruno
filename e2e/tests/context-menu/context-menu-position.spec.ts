import { test, expect, type Locator } from '../../playwright';
import {
  buildCommonLocators,
  buildModalLocators,
  createCollection,
  createExampleFromSidebar,
  createRequest,
  toggleRequestExamples
} from '../../pages';
import { boxOf, closeAllCollectionsAndMenus, rightClickRow } from '../../pages/shared-ui/context-menu';

const COLLECTION = 'Context Menu Position';
const REQUEST = 'Context Menu Request';
const EXAMPLE = 'Context Menu Example';

// Tippy rounds the menu position to whole pixels, so allow a pixel or two of slack.
const MAX_OFFSET = 2;

const expectMenuOnPoint = async (menu: Locator, point: { x: number; y: number }) => {
  const menuBox = await boxOf(menu);
  expect(Math.abs(menuBox.x - point.x)).toBeLessThanOrEqual(MAX_OFFSET);
  expect(Math.abs(menuBox.y - point.y)).toBeLessThanOrEqual(MAX_OFFSET);
};

test.describe('Sidebar row context menu position', () => {
  test.afterEach(async ({ page }) => {
    await closeAllCollectionsAndMenus(page);
  });

  test('Right-clicking a collection row opens its menu at the pointer', async ({ page, createTmpDir }) => {
    const { sidebar } = buildCommonLocators(page);
    const rowMenu = sidebar.rowMenu(COLLECTION, 'collection');
    const row = sidebar.collectionRow(COLLECTION);
    const testDir = await createTmpDir('context-menu-position');

    await createCollection(page, COLLECTION, testDir);

    // Well inside the row, away from its ⋯ button
    const point = await rightClickRow(page, row);

    await test.step('The menu opens with its top-left corner on the pointer', async () => {
      await expect(rowMenu.popup()).toBeVisible();
      await expectMenuOnPoint(rowMenu.popup(), point);
    });
  });

  test('Right-clicking a request row opens its menu at the pointer', async ({ page, createTmpDir }) => {
    const { sidebar } = buildCommonLocators(page);
    const rowMenu = sidebar.rowMenu(REQUEST, 'item');
    const row = sidebar.itemRow(REQUEST);
    const testDir = await createTmpDir('context-menu-position-item');

    await createCollection(page, COLLECTION, testDir);
    await createRequest(page, REQUEST, COLLECTION, { url: 'https://echo.usebruno.com', method: 'GET' });

    // Well inside the row, away from its ⋯ button
    const point = await rightClickRow(page, row);

    await test.step('The menu opens with its top-left corner on the pointer', async () => {
      await expect(rowMenu.popup()).toBeVisible();
      await expectMenuOnPoint(rowMenu.popup(), point);
    });
  });

  test('The menu stays where it opened when one of its items is right-clicked', async ({
    page,
    createTmpDir
  }) => {
    const { sidebar } = buildCommonLocators(page);
    const rowMenu = sidebar.rowMenu(REQUEST, 'item');
    const row = sidebar.itemRow(REQUEST);
    const testDir = await createTmpDir('context-menu-stays-put');

    await createCollection(page, COLLECTION, testDir);
    await createRequest(page, REQUEST, COLLECTION, { url: 'https://echo.usebruno.com', method: 'GET' });

    const point = await rightClickRow(page, row);
    await expect(rowMenu.popup()).toBeVisible();
    const openedAt = await boxOf(rowMenu.popup());

    await test.step('Right-click one of the menu items', async () => {
      await rowMenu.item('copy').click({ button: 'right' });
    });

    await test.step('The menu is still open where it was', async () => {
      await expect(rowMenu.popup()).toBeVisible();
      await expectMenuOnPoint(rowMenu.popup(), point);
      const stillAt = await boxOf(rowMenu.popup());
      expect(Math.abs(stillAt.x - openedAt.x)).toBeLessThanOrEqual(MAX_OFFSET);
      expect(Math.abs(stillAt.y - openedAt.y)).toBeLessThanOrEqual(MAX_OFFSET);
    });
  });

  test('After a right-click, the ⋯ button still opens the menu under the button', async ({
    page,
    createTmpDir
  }) => {
    const { sidebar } = buildCommonLocators(page);
    const rowMenu = sidebar.rowMenu(COLLECTION, 'collection');
    const row = sidebar.collectionRow(COLLECTION);
    const testDir = await createTmpDir('context-menu-trigger');

    await createCollection(page, COLLECTION, testDir);
    const rowBox = await boxOf(row);

    await test.step('Right-click the row, then close the menu', async () => {
      await rightClickRow(page, row);
      await expect(rowMenu.popup()).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(rowMenu.popup()).toBeHidden();
    });

    await test.step('Click the ⋯ button', async () => {
      await rowMenu.trigger().click();
      await expect(rowMenu.popup()).toBeVisible();
    });

    await test.step('The menu hangs below the ⋯ button, on its side of the row', async () => {
      const triggerBox = await boxOf(rowMenu.trigger());
      const menuBox = await boxOf(rowMenu.popup());
      expect(menuBox.y).toBeGreaterThanOrEqual(triggerBox.y + triggerBox.height);
      expect(menuBox.x).toBeGreaterThan(rowBox.x + rowBox.width / 2);
    });
  });
});

test.describe('Request tab context menu position', () => {
  test.afterEach(async ({ page }) => {
    await closeAllCollectionsAndMenus(page);
  });

  test('Right-clicking a request tab opens its menu at the pointer', async ({ page, createTmpDir }) => {
    const { tabs } = buildCommonLocators(page);
    const tabMenu = tabs.requestTabMenu();
    const label = tabs.requestTab(REQUEST);
    const testDir = await createTmpDir('tab-context-menu-position');

    await createCollection(page, COLLECTION, testDir);
    await createRequest(page, REQUEST, COLLECTION, { url: 'https://echo.usebruno.com', method: 'GET' });

    // Left of the close-gradient overlay, which covers the right end of a short tab name
    const point = await rightClickRow(page, label, 12);

    await test.step('The menu opens with its top-left corner on the pointer', async () => {
      await expect(tabMenu).toBeVisible();
      await expectMenuOnPoint(tabMenu, point);
    });
  });
});

// An example row renders its modals inside the row, so a right-click in one of them reaches the same
// handler as a right-click on the row itself.
test.describe('Context menus inside modals', () => {
  test.afterEach(async ({ page }) => {
    await closeAllCollectionsAndMenus(page);
  });

  test('Right-clicking inside the rename modal of an example does not open the row menu', async ({ page, createTmpDir }) => {
    const { sidebar } = buildCommonLocators(page);
    const modal = buildModalLocators(page);
    const rowMenu = sidebar.rowMenu(EXAMPLE, 'example');
    const testDir = await createTmpDir('context-menu-in-rename-modal');

    await createCollection(page, COLLECTION, testDir);
    await createRequest(page, REQUEST, COLLECTION, { url: 'https://echo.usebruno.com', method: 'GET' });
    await createExampleFromSidebar(page, REQUEST, EXAMPLE);
    await toggleRequestExamples(page, REQUEST, true);

    await test.step('Open the rename modal from the example row menu', async () => {
      await rightClickRow(page, sidebar.example(EXAMPLE));
      await expect(rowMenu.popup()).toBeVisible();
      await rowMenu.item('rename').click();
      await expect(modal.byTitle('Rename Example')).toBeVisible();
      await expect(rowMenu.popup()).toBeHidden();
    });

    await test.step('Right-click on the modal and on its backdrop', async () => {
      await modal.card().click({ button: 'right' });
      await expect(rowMenu.popup()).toBeHidden();

      await modal.backdrop().click({ button: 'right', position: { x: 10, y: 10 } });
      await expect(rowMenu.popup()).toBeHidden();
      await expect(modal.byTitle('Rename Example')).toBeVisible();
    });
  });
});
