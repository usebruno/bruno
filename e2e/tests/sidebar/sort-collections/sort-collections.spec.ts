import { test, expect } from '../../../playwright';
import { buildCommonLocators, closeAllCollections, setCollectionSortOrder, waitForSidebarCollections } from '../../../pages';

const OPENED_ORDER = ['Zebra', 'Mango', 'banana', 'Apple'];
const A_TO_Z_ORDER = ['Apple', 'banana', 'Mango', 'Zebra'];

test.describe('Sidebar collection sorting', () => {
  test.afterEach(async ({ pageWithUserData: page }) => {
    await setCollectionSortOrder(page, 'default');
    await closeAllCollections(page);
  });

  test('TC-2636 : should sort collections in A-Z order', { tag: '@sanity' }, async ({ pageWithUserData: page }) => {
    const { sidebar } = buildCommonLocators(page);

    await test.step('Collections are listed in the order they were opened', async () => {
      await waitForSidebarCollections(page, OPENED_ORDER);
      await expect(sidebar.collection()).toHaveText(OPENED_ORDER);
    });

    await test.step('Click the sidebar more actions menu', async () => {
      await sidebar.collectionsActionsMenu().click();
      await expect(sidebar.sortCollectionsMenuItem()).toHaveText('Sort A-Z');
    });

    await test.step('Click the Sort A-Z option', async () => {
      await sidebar.sortCollectionsMenuItem().click();
    });

    await test.step('Collections are sorted in A-Z order', async () => {
      await expect(sidebar.collection()).toHaveText(A_TO_Z_ORDER);
    });
  });
});
