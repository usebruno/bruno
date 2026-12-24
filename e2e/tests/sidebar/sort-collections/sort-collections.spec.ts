import { test, expect } from '../../../playwright';
import { buildCommonLocators, closeAllCollections, setCollectionSortOrder } from '../../../pages';

const OPENED_ORDER = ['Zebra', 'Mango', 'banana', 'Apple'];
const A_TO_Z_ORDER = ['Apple', 'banana', 'Mango', 'Zebra'];

test.describe('Sidebar collection sorting', () => {
  test.afterEach(async ({ pageWithUserData: page }) => {
    await setCollectionSortOrder(page, 'default');
    await closeAllCollections(page);
  });

  test('TC-2636: should sort collections in A-Z order', { tag: '@sanity' }, async ({ pageWithUserData: page }) => {
    const { sidebar } = buildCommonLocators(page);
    const collectionNames = sidebar.collection();

    await expect(collectionNames).toHaveText(OPENED_ORDER);

    await test.step('Click the sidebar more actions menu', async () => {
      await sidebar.collectionsActionsMenu().click();
      await expect(sidebar.sortCollectionsMenuItem()).toHaveText('Sort A-Z');
    });

    await test.step('Click the Sort A-Z option', async () => {
      await sidebar.sortCollectionsMenuItem().click();
    });

    await test.step('Collections are sorted in A-Z order', async () => {
      await expect(collectionNames).toHaveText(A_TO_Z_ORDER);
    });

    const customOrder = ['Mango', 'Zebra', 'banana', 'Apple'];

    await test.step('Move Mango above Zebra', async () => {
      await setCollectionSortOrder(page, 'default');
      await expect(collectionNames).toHaveText(OPENED_ORDER);
      await sidebar.collectionRow('Mango').dragTo(sidebar.collectionRow('Zebra'), {
        targetPosition: { x: 5, y: 5 }
      });
      await expect(collectionNames).toHaveText(customOrder);
    });

    await test.step('Sort alphabetically and clear the sort', async () => {
      await setCollectionSortOrder(page, 'alphabetical');
      await expect(collectionNames).toHaveText(A_TO_Z_ORDER);
      await setCollectionSortOrder(page, 'default');
      await expect(collectionNames).toHaveText(customOrder);
    });

    await test.step('Move Apple above banana without disturbing Mango and Zebra', async () => {
      await sidebar.collectionRow('Apple').dragTo(sidebar.collectionRow('banana'), {
        targetPosition: { x: 5, y: 5 }
      });
      await expect(collectionNames).toHaveText(['Mango', 'Zebra', 'Apple', 'banana']);
    });
  });
});
