import { test, expect } from '../../playwright';
import { buildMockServerLocators, createMockServerFromCollection, deleteMockServerFromSidebar, openCreateMockServerModal, openMockServerFromSidebar } from '../../pages';

const COLLECTION_NAME = 'mock-server-test-collection';
const MENU_TEST_SERVER_NAME = 'Menu_Actions_Mock_Server';
const EXPECTED_ACTIONS_MENU_ITEMS = ['Start Server', 'Rename', 'Clone', 'Settings', 'Delete'];

test.describe('Create mock server modal validation', () => {
  test('TC-4902: Verify Create Mock Server modal UI with default selections source as Collection and switch to API Spec and Standalone', { tag: '@sanity' }, async ({
    pageWithUserData: page
  }) => {
    const ms = buildMockServerLocators(page);

    await ms.collectionRow(COLLECTION_NAME).waitFor({ state: 'visible' });
    const mockServerCountBefore = await ms.sidebarItems().count();
    await openCreateMockServerModal(page);

    await test.step('Validate default modal state when source is Collection', async () => {
      await expect(ms.modalTitle()).toHaveText('Create Mock Server');

      await expect(ms.nameInput()).toHaveValue('');
      await expect(ms.nameInput()).toBeFocused();

      await expect(ms.sourceCollectionRadio()).toBeChecked();
      await expect(ms.sourceSpecRadio()).not.toBeChecked();
      await expect(ms.sourceManualRadio()).not.toBeChecked();

      await expect(ms.collectionSelectedOption()).toHaveText('Select a collection');

      await expect(ms.syncOnCreateCheckbox()).toBeChecked();
      await expect(ms.syncOnCreateCheckbox()).toHaveAccessibleName('Sync mock responses with collection examples');

      await expect(ms.advancedSettingsToggle()).toHaveText('Advanced settings');
      await expect(ms.createModal()).toContainText('Bruno will pick the next available port automatically.');

      await ms.advancedSettingsToggle().click();
      await expect(ms.portInput()).toBeVisible();
      await expect(ms.settingsDelayInput()).toHaveValue('0');
      await ms.advancedSettingsToggle().click();

      await expect(ms.modalSubmit()).toHaveText('Create');
    });

    await test.step('Switch Source to API Spec', async () => {
      await ms.sourceSpecRadio().click();

      await expect(ms.specBrowseBtn()).toHaveText('Choose an API spec file…');
      await expect(ms.createModal()).toContainText('OpenAPI or Swagger file (.yaml, .yml, .json).');

      await expect(ms.syncOnCreateCheckbox()).toBeChecked();
      await expect(ms.syncOnCreateCheckbox()).toHaveAccessibleName('Sync mock responses with API spec');
    });

    await test.step('Switch Source to Standalone', async () => {
      await ms.sourceManualRadio().click();
      await expect(ms.createModal()).toContainText('A standalone mock server has no source. Add responses manually from the dashboard.');
    });

    await test.step('Dismiss modal via Cancel', async () => {
      await ms.modalCancel().click();
    });

    await openCreateMockServerModal(page);

    await test.step('Dismiss modal via close button (X)', async () => {
      await ms.modalClose().click();
    });

    await test.step('Verify no mock server entry was created', async () => {
      await expect(ms.sidebarItems()).toHaveCount(mockServerCountBefore);
    });
  });

  test('does not show name errors while typing, then clears them on change after Create', async ({
    pageWithUserData: page
  }) => {
    const ms = buildMockServerLocators(page);

    await openCreateMockServerModal(page);
    await ms.sourceManualRadio().click();

    await test.step('Typing before the first Create click does not show a name error', async () => {
      await ms.nameInput().fill('x');
      await ms.nameInput().fill('');
      await expect(ms.nameRequiredError()).toHaveCount(0);
    });

    await test.step('Create with an empty name shows the error and keeps the modal open', async () => {
      await ms.modalSubmit().click();
      await expect(ms.createModal()).toBeVisible();
      await expect(ms.nameRequiredError()).toBeVisible();
    });

    await test.step('Typing a name clears the error without another Create click', async () => {
      await ms.nameInput().fill('Standalone Validation Server');
      await expect(ms.nameRequiredError()).toHaveCount(0);
    });

    await test.step('A single Create click then submits', async () => {
      await ms.modalSubmit().click();
      await expect(ms.dashboard()).toBeVisible({ timeout: 10000 });
    });
  });

  test('TC-4906: Verify the collection required error is cleared when a collection is selected after clicking Create', { tag: '@sanity' }, async ({
    pageWithUserData: page
  }) => {
    const ms = buildMockServerLocators(page);

    await openCreateMockServerModal(page);
    await ms.nameInput().fill('Collection Validation Server');

    await test.step('Create with no collection shows the error and keeps the modal open', async () => {
      await ms.sourceCollectionRadio().click();
      await ms.modalSubmit().click();
      await expect(ms.createModal()).toBeVisible();
      await expect(ms.collectionRequiredError()).toBeVisible();
    });

    await test.step('Choosing a collection clears the error', async () => {
      await ms.collectionSelect().selectOption({ label: COLLECTION_NAME });
      await expect(ms.collectionRequiredError()).toHaveCount(0);
    });

    await ms.modalCancel().click();
    await expect(ms.createModal()).toHaveCount(0);
  });
});

test.describe('Mock server sidebar actions menu', () => {
  test('TC-4909: Verify mock server actions tooltip and menu items', { tag: '@sanity' }, async ({
    pageWithUserData: page
  }) => {
    const ms = buildMockServerLocators(page);

    await createMockServerFromCollection(page, COLLECTION_NAME, MENU_TEST_SERVER_NAME);
    await openMockServerFromSidebar(page, MENU_TEST_SERVER_NAME);

    await test.step('Hover on mock server row and verify three-dot actions tooltip', async () => {
      await ms.sidebarItem(MENU_TEST_SERVER_NAME).hover();
      await expect(ms.sidebarItemActions(MENU_TEST_SERVER_NAME)).toHaveAttribute('title', 'Mock server actions');
    });

    await test.step('Click three-dot menu and verify actions list in order', async () => {
      await ms.sidebarItemActions(MENU_TEST_SERVER_NAME).click();
      await expect(ms.sidebarMenuItems()).toHaveText(EXPECTED_ACTIONS_MENU_ITEMS);
      await page.keyboard.press('Escape');
      await expect(ms.sidebarMenuItems()).toHaveCount(0);
    });

    await deleteMockServerFromSidebar(page, MENU_TEST_SERVER_NAME);
  });
});
