import { test, expect, closeElectronApp, Page } from '../../../playwright';
import { buildSidebarLocators } from '../../../pages';
import { waitForReadyPage } from '../../../utils';

const getSidebarWidth = (page: Page) =>
  buildSidebarLocators(page).sidebarContainer().evaluate((el: HTMLElement) => el.offsetWidth);

async function resizeSidebar(page: Page, targetWidth: number) {
  const dragHandle = buildSidebarLocators(page).dragHandle();
  await expect(dragHandle).toBeVisible({ timeout: 10000 });

  const handleBox = await dragHandle.boundingBox();
  expect(handleBox).not.toBeNull();

  if (handleBox) {
    // The main pane overlaps part of the handle, so grab its left edge
    await page.mouse.move(handleBox.x + 1, handleBox.y + handleBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(targetWidth, handleBox.y + handleBox.height / 2, { steps: 20 });
    await page.mouse.up();
  }
}

test.describe('Sidebar persistence', () => {
  test('starts expanded at the default width', async ({ launchElectronApp, createTmpDir }) => {
    const userDataPath = await createTmpDir('sidebar-defaults');
    const app = await launchElectronApp({ userDataPath });
    const page = await waitForReadyPage(app);

    await expect.poll(() => getSidebarWidth(page)).toBe(250);

    await closeElectronApp(app);
  });

  test('restores the collapsed state after a restart', async ({ launchElectronApp, createTmpDir }) => {
    test.setTimeout(60000);
    const userDataPath = await createTmpDir('sidebar-collapsed');

    await test.step('Collapse the sidebar', async () => {
      const app = await launchElectronApp({ userDataPath });
      const page = await waitForReadyPage(app);

      await buildSidebarLocators(page).toggleSidebarButton().click();
      await expect.poll(() => getSidebarWidth(page)).toBe(0);

      await closeElectronApp(app);
    });

    await test.step('Sidebar is still collapsed after restart', async () => {
      const app = await launchElectronApp({ userDataPath });
      const page = await waitForReadyPage(app);

      await expect.poll(() => getSidebarWidth(page)).toBe(0);

      await closeElectronApp(app);
    });
  });

  test('restores the width after a restart', async ({ launchElectronApp, createTmpDir }) => {
    test.setTimeout(60000);
    const userDataPath = await createTmpDir('sidebar-width');
    const TARGET_WIDTH = 380;

    await test.step('Resize the sidebar', async () => {
      const app = await launchElectronApp({ userDataPath });
      const page = await waitForReadyPage(app);

      await resizeSidebar(page, TARGET_WIDTH);
      await expect.poll(async () => Math.abs((await getSidebarWidth(page)) - TARGET_WIDTH)).toBeLessThan(15);

      await closeElectronApp(app);
    });

    await test.step('Sidebar keeps the width after restart', async () => {
      const app = await launchElectronApp({ userDataPath });
      const page = await waitForReadyPage(app);

      await expect.poll(async () => Math.abs((await getSidebarWidth(page)) - TARGET_WIDTH)).toBeLessThan(15);

      await closeElectronApp(app);
    });
  });
});
