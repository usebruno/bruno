import { test, expect, closeElectronApp } from '../../../../playwright';
import path from 'path';
import { buildFolderLocators, buildSidebarLocators, collapseCollection, collapseFolder, expandCollection, expandFolder } from '../../../../pages';
import { initBruCollection, writeBruFolder, writeBruRequest } from '../../../../utils/data/bru-collection';
import { CACHE_MODES, launchWithUnmountedCollections, parseMatchCount } from '../helpers';

for (const cacheMode of CACHE_MODES.filter((mode) => mode.enabled)) {
  test(`[${cacheMode.label}] collapses and expands folders and collections in search results of unmounted collections`, async ({ launchElectronApp, createTmpDir }) => {
    test.setTimeout(120_000);
    const root = await createTmpDir(`search-collapse-${cacheMode.tag}`);
    const collectionB = path.join(root, 'CollectionB');
    initBruCollection(collectionB, 'CollectionB');
    const folderB = writeBruFolder(collectionB, 'grp', 1);
    writeBruRequest(folderB, 'hit-b1', { seq: 1 });
    writeBruRequest(folderB, 'other-b1', { seq: 2 });
    writeBruRequest(collectionB, 'hit-b2', { seq: 2 });
    writeBruRequest(collectionB, 'other-b2', { seq: 3 });

    const { app, page } = await launchWithUnmountedCollections(
      { launchElectronApp, createTmpDir },
      'search-collapse',
      cacheMode,
      [collectionB]
    );
    const sidebar = buildSidebarLocators(page);
    const folderChevron = buildFolderLocators(page).chevron('grp');
    const collectionChevron = sidebar.collectionChevron('CollectionB');
    const matchCount = async () => parseMatchCount(await sidebar.searchMatchCount().textContent());

    try {
      await test.step('Search shows only the matching requests, with the folder and collection expanded and 2 matches counted', async () => {
        await sidebar.searchToggle().click();
        await sidebar.searchInput().fill('hit');
        await expect(sidebar.itemRow('hit-b1')).toBeVisible({ timeout: 30_000 });
        await expect(sidebar.itemRow('hit-b2')).toBeVisible();
        await expect(folderChevron).toHaveClass(/rotate-90/);
        await expect(collectionChevron).toHaveClass(/rotate-90/);
        await expect(sidebar.itemRow('other-b1')).toHaveCount(0);
        await expect(sidebar.itemRow('other-b2')).toHaveCount(0);
        await expect.poll(matchCount).toBe(2);
      });

      await test.step('Folder chevron hides and shows the folder\'s match, and the match count stays 2', async () => {
        await collapseFolder(page, 'grp');
        await expect(sidebar.itemRow('hit-b1')).toHaveCount(0);
        await expect(sidebar.itemRow('hit-b2')).toBeVisible();
        await expect(folderChevron).not.toHaveClass(/rotate-90/);
        await expect.poll(matchCount).toBe(2);

        await expandFolder(page, 'grp');
        await expect(sidebar.itemRow('hit-b1')).toBeVisible();
        await expect(folderChevron).toHaveClass(/rotate-90/);
      });

      await test.step('Collection chevron hides and shows all its matches, and the match count stays 2', async () => {
        await collapseCollection(page, 'CollectionB');
        await expect(sidebar.itemRow('grp')).toHaveCount(0);
        await expect(sidebar.itemRow('hit-b2')).toHaveCount(0);
        await expect(collectionChevron).not.toHaveClass(/rotate-90/);
        await expect.poll(matchCount).toBe(2);

        await expandCollection(page, 'CollectionB');
        await expect(sidebar.itemRow('hit-b1')).toBeVisible();
        await expect(sidebar.itemRow('hit-b2')).toBeVisible();
        await expect(collectionChevron).toHaveClass(/rotate-90/);
      });

      await test.step('Changing the search text expands collapsed folders again', async () => {
        await collapseFolder(page, 'grp');
        await expect(sidebar.itemRow('hit-b1')).toHaveCount(0);
        await sidebar.searchInput().fill('hit-b');
        await expect(sidebar.itemRow('hit-b1')).toBeVisible();
        await expect(folderChevron).toHaveClass(/rotate-90/);
      });
    } finally {
      await closeElectronApp(app);
    }
  });
}
