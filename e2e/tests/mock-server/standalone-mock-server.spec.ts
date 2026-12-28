import { test, expect } from '../../playwright';
import { buildMockServerLocators, deleteMockServerFromSidebar, openCreateMockServerModal } from '../../pages';

const STANDALONE_MOCK_SERVER_NAME = 'Standalone_Mock_Server';

test.describe('Standalone Mock Server', () => {
  test('TC-4908: Create standalone mock server', { tag: '@sanity' }, async ({
    pageWithUserData: page
  }) => {
    const ms = buildMockServerLocators(page);

    await openCreateMockServerModal(page);

    await test.step('Enter name, select source as Standalone and create the standalone mock server', async () => {
      await ms.nameInput().fill(STANDALONE_MOCK_SERVER_NAME);
      await ms.sourceManualRadio().click();
      await ms.modalSubmit().click();
    });

    await test.step('Verify standalone mock server in sidebar and dashboard', async () => {
      await expect(ms.sidebarItem(STANDALONE_MOCK_SERVER_NAME)).toBeVisible();
      await expect(ms.sourceLabel()).toHaveText('Source: Standalone');
      await expect(ms.statusText()).toHaveText('Stopped');
      await expect(ms.tabResponses()).toBeVisible();
      await expect(ms.tabRoutes()).toBeVisible();
      await expect(ms.tabLog()).toBeVisible();
    });

    await deleteMockServerFromSidebar(page, STANDALONE_MOCK_SERVER_NAME);
  });
});
