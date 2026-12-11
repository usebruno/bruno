import { expect, test } from '../../../playwright';
import { buildCommonLocators, closeAllCollections, revealFolderRow } from '../../../pages';
import { fillAndCreateNewRequest, modifier, pressShortcut } from '../helpers';

const COLLECTION_NAME = 'nested-folders';

const FOLDER_LEVELS = [
  { folderPath: ['level-1'], requestName: 'from-level-1' },
  { folderPath: ['level-1', 'level-2'], requestName: 'from-level-2' },
  { folderPath: ['level-1', 'level-2', 'level-3'], requestName: 'from-level-3' }
];

test.describe('Shortcut Keys - New Request in nested folders', () => {
  test.describe.configure({ mode: 'default' });

  test.afterAll(async ({ pageWithUserData: page }) => {
    await closeAllCollections(page);
  });

  test('TC-3112: Cmd/Ctrl+N on the collection creates the request at the collection root', { tag: '@sanity' }, async ({ pageWithUserData: page }) => {
    const { sidebar } = buildCommonLocators(page);
    const requestName = 'from-collection-root';

    await test.step('Select the collection and press Cmd/Ctrl+N', async () => {
      await sidebar.collectionRow(COLLECTION_NAME).click();
      await pressShortcut(page, modifier, 'KeyN');
    });

    await test.step('Fill the request details and create it', async () => {
      await fillAndCreateNewRequest(page, requestName);
    });

    await test.step('Verify the request is created at the collection root', async () => {
      await expect(sidebar.collectionRootItem(COLLECTION_NAME, requestName)).toBeVisible();
    });
  });

  for (const { folderPath, requestName } of FOLDER_LEVELS) {
    const folderName = folderPath[folderPath.length - 1];

    test(`TC-3112: Cmd/Ctrl+N on folder "${folderName}" creates the request in that folder`, { tag: '@sanity' }, async ({ pageWithUserData: page }) => {
      const { sidebar } = buildCommonLocators(page);

      const folderRow = await revealFolderRow(page, COLLECTION_NAME, folderPath);
      await test.step(`Select folder "${folderName}" and press Cmd/Ctrl+N`, async () => {
        await folderRow.click();
        await pressShortcut(page, modifier, 'KeyN');
      });

      await test.step('Fill the request details and create it', async () => {
        await fillAndCreateNewRequest(page, requestName);
      });

      await test.step(`Verify the request is created inside folder "${folderName}"`, async () => {
        await expect(sidebar.folderRequest(folderName, requestName)).toBeVisible();
      });
    });
  }
});
