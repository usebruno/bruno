import * as path from 'path';
import { test, expect } from '../../playwright';
import { activeTabIsInStrip, buildCommonLocators, closeAllTabs } from '../../pages';
import {
  buildApiSpecPanelLocators,
  middleClickCloseApiSpecTab,
  openApiSpecFromDialog,
  openApiSpecSidebarItem,
  removeAllApiSpecsFromWorkspace
} from '../../pages/api-spec';

// The sidebar shows the spec's title ("Simple Test API"); its tab must show the file name instead.
const SPEC = { file: 'openapi-simple.json', name: 'Simple Test API' };
const SPEC_PATH = path.resolve(__dirname, '..', 'import', 'openapi', 'fixtures', SPEC.file);

test.describe('API spec opened from the sidebar', () => {
  test.beforeAll(async ({ electronApp }) => {
    await electronApp.evaluate(({ dialog }) => {
      (dialog as any).__savedShowOpenDialogForSidebarSpecTab = dialog.showOpenDialog;
    });
  });

  test.afterEach(async ({ page }) => {
    await removeAllApiSpecsFromWorkspace(page);
    await closeAllTabs(page);
  });

  test.afterAll(async ({ electronApp }) => {
    await electronApp.evaluate(({ dialog }) => {
      dialog.showOpenDialog = (dialog as any).__savedShowOpenDialogForSidebarSpecTab;
      delete (dialog as any).__savedShowOpenDialogForSidebarSpecTab;
    });
  });

  test('TC-7368: Verify sidebar spec opens as a workspace tab named with the file name', { tag: '@sanity' }, async ({
    page,
    electronApp
  }) => {
    const { tabs } = buildCommonLocators(page);
    const { sidebarRow, specTabContent } = buildApiSpecPanelLocators(page);
    const specTab = tabs.tabByName(SPEC.file);

    await test.step('Add the API spec to the sidebar and close the tab it opens', async () => {
      await openApiSpecFromDialog(page, electronApp, SPEC_PATH);
      await expect(sidebarRow(SPEC.name)).toBeVisible();
      await expect(specTab).toBeVisible();
      await middleClickCloseApiSpecTab(page, SPEC.file);
      await expect(specTab).toHaveCount(0);
    });

    await test.step('Click the API spec in the sidebar', async () => {
      await openApiSpecSidebarItem(page, SPEC.name);
    });

    await test.step('Verify that the spec opens as a tab titled with the file name', async () => {
      await expect(specTab).toBeVisible();
      await expect(specTab).toHaveAttribute('aria-selected', 'true');
      await expect(tabs.tabLabel(specTab)).toHaveText(SPEC.file);
      await expect(sidebarRow(SPEC.name)).toHaveAttribute('data-selected', 'true');
    });

    await test.step('Verify that the tab strip stays visible and no full-screen spec page replaces it', async () => {
      await expect(tabs.scrollContainer()).toBeVisible();
      await expect.poll(() => activeTabIsInStrip(page)).toBe(true);
      await expect(specTabContent()).toBeVisible();
    });
  });
});
