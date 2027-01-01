import { test, expect, closeElectronApp } from '../../../playwright';
import path from 'path';
import { buildCommonLocators, collapseFolder, expandFolder } from '../../../pages';
import {
  waitForReadyPage,
  initBruCollection,
  writeBruRequest,
  writeBruFolder
} from '../../../utils';

const COLLECTION_NAME = 'SidebarAlignmentCol';

const buildCollectionOnDisk = (dir: string) => {
  initBruCollection(dir, COLLECTION_NAME);
  writeBruRequest(dir, 'root-request', { seq: 1 });
  writeBruFolder(dir, 'root-folder', 2);

  const nestedFolder = writeBruFolder(dir, 'nested-folder', 1);
  writeBruRequest(nestedFolder, 'request-with-examples', { seq: 1, examples: ['example-one'] });
  writeBruRequest(nestedFolder, 'request-without-examples', { seq: 2 });
};

test.describe('Sidebar item alignment', () => {
  test('keeps folders and requests aligned at the same hierarchy level', async ({ launchElectronApp, createTmpDir }) => {
    const collectionDir = path.join(await createTmpDir('sidebar-alignment'), COLLECTION_NAME);
    buildCollectionOnDisk(collectionDir);

    const app = await launchElectronApp({
      initUserDataPath: path.join(__dirname, 'init-user-data'),
      templateVars: { collectionPath: collectionDir.split(path.sep).join('/') }
    });
    const page = await waitForReadyPage(app);
    const locators = buildCommonLocators(page);
    const row = locators.sidebar.item;
    const collectionChevron = locators.sidebar.collectionChevron(COLLECTION_NAME);

    try {
      await collectionChevron.click();
      await expect(row('root-request')).toBeVisible({ timeout: 15000 });
      await expect(row('root-folder')).toBeVisible();

      await expandFolder(page, 'nested-folder');
      await expect(row('request-with-examples')).toBeVisible();
      await expect(row('request-without-examples')).toBeVisible();

      const withExamples = row('request-with-examples');
      const withoutExamples = row('request-without-examples');
      const withExamplesIcon = withExamples.locator('.item-name').evaluate((el) => el.parentElement?.getBoundingClientRect().left);
      const withoutExamplesIcon = withoutExamples.locator('.item-name').evaluate((el) => el.parentElement?.getBoundingClientRect().left);

      await expect(withExamples).toBeVisible();
      await expect(withoutExamples).toBeVisible();
      expect(await withExamplesIcon).toBe(await withoutExamplesIcon);
    } finally {
      await closeElectronApp(app);
    }
  });
});
