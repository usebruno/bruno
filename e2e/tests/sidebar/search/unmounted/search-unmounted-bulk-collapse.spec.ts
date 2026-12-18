import { test, expect, closeElectronApp } from '../../../../playwright';
import path from 'path';
import { buildSidebarLocators, buildDropdownLocators, buildFolderLocators } from '../../../../pages';
import { SELECT_MODIFIER } from '../../../../pages/environment/environment';
import { initBruCollection, writeBruFolder, writeBruRequest } from '../../../../utils/data/bru-collection';
import { CACHE_MODES, launchWithUnmountedCollections } from '../helpers';

const writeNestedFolders = (collectionDir: string, folderNames: string[], requestNames: string[]) => {
  let parentDir = collectionDir;
  folderNames.forEach((folderName, index) => {
    parentDir = writeBruFolder(parentDir, folderName, 1);
    writeBruRequest(parentDir, requestNames[index], { seq: 1 });
  });
};

for (const cacheMode of CACHE_MODES.filter((mode) => mode.enabled)) {
  test(`[${cacheMode.label}] bulk collapses and expands nested folders and collections in search results`, async ({ launchElectronApp, createTmpDir }) => {
    test.setTimeout(120_000);
    const root = await createTmpDir(`search-bulk-collapse-${cacheMode.tag}`);
    const collectionA = path.join(root, 'CollectionA');
    const collectionB = path.join(root, 'CollectionB');
    initBruCollection(collectionA, 'CollectionA');
    initBruCollection(collectionB, 'CollectionB');
    writeNestedFolders(collectionA, ['amber', 'azure', 'aqua'], ['hit-a1', 'hit-a2', 'hit-a3']);
    writeNestedFolders(collectionB, ['birch', 'beech', 'bamboo'], ['hit-b1', 'hit-b2', 'hit-b3']);

    const { app, page } = await launchWithUnmountedCollections(
      { launchElectronApp, createTmpDir },
      'search-bulk-collapse',
      cacheMode,
      [collectionA, collectionB]
    );
    const sidebar = buildSidebarLocators(page);
    const dropdown = buildDropdownLocators(page);
    const folderChevron = buildFolderLocators(page).chevron;
    const allItemRows = ['amber', 'hit-a1', 'azure', 'hit-a2', 'aqua', 'hit-a3', 'birch', 'hit-b1', 'beech', 'hit-b2', 'bamboo', 'hit-b3'];

    const expectItemRows = async ({ visible, hidden = [] }: { visible: string[]; hidden?: string[] }) => {
      for (const name of visible) await expect(sidebar.itemRow(name)).toBeVisible();
      for (const name of hidden) await expect(sidebar.itemRow(name)).toHaveCount(0);
    };

    const bulkToggleFolders = async (folderNames: string[], menuLabel: 'Collapse Selected' | 'Expand Selected') => {
      for (const folderName of folderNames) await sidebar.itemRow(folderName).click({ modifiers: [SELECT_MODIFIER] });
      await sidebar.itemRow(folderNames[folderNames.length - 1]).click({ button: 'right' });
      await dropdown.item(menuLabel).click();
    };

    const bulkToggleCollections = async (collectionNames: string[], menuLabel: 'Collapse Selected' | 'Expand Selected') => {
      for (const collectionName of collectionNames) await sidebar.collection(collectionName).click({ modifiers: [SELECT_MODIFIER] });
      await sidebar.collectionRow(collectionNames[collectionNames.length - 1]).click({ button: 'right' });
      await dropdown.item(menuLabel).click();
    };

    try {
      await test.step('Mount CollectionA only, then search', async () => {
        await sidebar.collection('CollectionA').click();
        await expect(sidebar.itemRow('amber')).toBeVisible({ timeout: 30_000 });
        await sidebar.searchToggle().click();
        await sidebar.searchInput().fill('hit');
        await expect(sidebar.itemRow('hit-b3')).toBeVisible({ timeout: 30_000 });
        await expectItemRows({ visible: allItemRows });
      });

      await test.step('Collapse Selected on mid-level folders hides only their subtrees', async () => {
        await bulkToggleFolders(['azure', 'beech'], 'Collapse Selected');
        await expectItemRows({
          visible: ['amber', 'hit-a1', 'azure', 'birch', 'hit-b1', 'beech'],
          hidden: ['hit-a2', 'aqua', 'hit-a3', 'hit-b2', 'bamboo', 'hit-b3']
        });
        await expect(folderChevron('azure')).not.toHaveClass(/rotate-90/);
        await expect(folderChevron('beech')).not.toHaveClass(/rotate-90/);
        await expect(folderChevron('amber')).toHaveClass(/rotate-90/);
        await expect(folderChevron('birch')).toHaveClass(/rotate-90/);
      });

      await test.step('Expand Selected on the same folders shows their subtrees again', async () => {
        await bulkToggleFolders(['azure', 'beech'], 'Expand Selected');
        await expectItemRows({ visible: allItemRows });
        await expect(folderChevron('azure')).toHaveClass(/rotate-90/);
        await expect(folderChevron('beech')).toHaveClass(/rotate-90/);
      });

      await test.step('Collapse Selected on a top-level and a deepest folder hides each subtree', async () => {
        await bulkToggleFolders(['amber', 'bamboo'], 'Collapse Selected');
        await expectItemRows({
          visible: ['amber', 'birch', 'hit-b1', 'beech', 'hit-b2', 'bamboo'],
          hidden: ['hit-a1', 'azure', 'hit-a2', 'aqua', 'hit-a3', 'hit-b3']
        });
        await expect(folderChevron('amber')).not.toHaveClass(/rotate-90/);
        await expect(folderChevron('bamboo')).not.toHaveClass(/rotate-90/);
      });

      await test.step('Expand Selected on those folders restores every nested level', async () => {
        await bulkToggleFolders(['amber', 'bamboo'], 'Expand Selected');
        await expectItemRows({ visible: allItemRows });
        await expect(folderChevron('amber')).toHaveClass(/rotate-90/);
        await expect(folderChevron('bamboo')).toHaveClass(/rotate-90/);
      });

      await test.step('Collapse Selected on the mounted and unmounted collections hides all their rows', async () => {
        await bulkToggleCollections(['CollectionA', 'CollectionB'], 'Collapse Selected');
        await expectItemRows({ visible: [], hidden: allItemRows });
        await expect(sidebar.collectionChevron('CollectionA')).not.toHaveClass(/rotate-90/);
        await expect(sidebar.collectionChevron('CollectionB')).not.toHaveClass(/rotate-90/);
      });

      await test.step('Expand Selected on the collections shows every nested level again', async () => {
        await bulkToggleCollections(['CollectionA', 'CollectionB'], 'Expand Selected');
        await expectItemRows({ visible: allItemRows });
        await expect(sidebar.collectionChevron('CollectionA')).toHaveClass(/rotate-90/);
        await expect(sidebar.collectionChevron('CollectionB')).toHaveClass(/rotate-90/);
      });
    } finally {
      await closeElectronApp(app);
    }
  });
}
