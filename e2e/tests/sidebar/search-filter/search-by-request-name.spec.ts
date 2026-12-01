import { test, expect } from '../../../playwright';
import { buildCommonLocators, closeAllCollections, openCollection, openSidebarSearch } from '../../../pages';

const COLLECTION_NAME = 'search-by-name';
const MATCHING_REQUEST = 'get-users';
const OTHER_REQUESTS = ['create-order', 'health-check'];

test.describe('Sidebar search by request name', () => {
  test.afterEach(async ({ pageWithUserData: page }) => {
    await closeAllCollections(page);
  });

  test('TC-2617 : should show the matching request when searching a valid request name', { tag: '@sanity' }, async ({ pageWithUserData: page }) => {
    const { sidebar } = buildCommonLocators(page);

    await test.step('open the fixture collection with all its requests listed', async () => {
      await openCollection(page, COLLECTION_NAME);
    });

    await test.step('click the search icon and enter a valid request name', async () => {
      await openSidebarSearch(page);
      await sidebar.searchInput().fill(MATCHING_REQUEST);
    });

    await test.step('the sidebar shows only the matching request', async () => {
      await expect(sidebar.searchInput()).toHaveValue(MATCHING_REQUEST);
      await expect(sidebar.collectionExact(COLLECTION_NAME)).toBeVisible();
      await expect(sidebar.itemsIn(COLLECTION_NAME, MATCHING_REQUEST)).toBeVisible();
      for (const requestName of OTHER_REQUESTS) {
        await expect(sidebar.itemByName(requestName)).toBeHidden();
      }
    });
  });
});
