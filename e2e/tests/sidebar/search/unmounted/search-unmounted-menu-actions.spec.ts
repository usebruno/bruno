import { test, expect, closeElectronApp } from '../../../../playwright';
import path from 'path';
import fs from 'fs';
import { buildSidebarLocators, cloneItem, createRequestViaModal, renameItemTo } from '../../../../pages';
import { initBruCollection, writeBruFolder, writeBruRequest } from '../../../../utils/data/bru-collection';
import { CACHE_MODES, countRequestFiles, launchWithUnmountedCollections } from '../helpers';

for (const cacheMode of CACHE_MODES.filter((mode) => mode.enabled)) {
  test(`[${cacheMode.label}] runs 3-dot menu actions on search results of unmounted collections`, async ({ launchElectronApp, createTmpDir }) => {
    test.setTimeout(120_000);
    const root = await createTmpDir(`search-menu-actions-${cacheMode.tag}`);
    const collectionA = path.join(root, 'CollectionA');
    const collectionB = path.join(root, 'CollectionB');
    const collectionC = path.join(root, 'CollectionC');
    initBruCollection(collectionA, 'CollectionA');
    initBruCollection(collectionB, 'CollectionB');
    initBruCollection(collectionC, 'CollectionC');
    writeBruRequest(collectionA, 'hit-a', { seq: 1 });
    writeBruRequest(collectionB, 'hit-b', { seq: 1 });
    const folderC = writeBruFolder(collectionC, 'grp-c', 1);
    writeBruRequest(folderC, 'hit-c', { seq: 1 });

    const { app, page } = await launchWithUnmountedCollections(
      { launchElectronApp, createTmpDir },
      'search-menu-actions',
      cacheMode,
      [collectionA, collectionB, collectionC]
    );
    const sidebar = buildSidebarLocators(page);

    try {
      await test.step('Search shows results from all three unmounted collections', async () => {
        await sidebar.searchToggle().click();
        await sidebar.searchInput().fill('hit');
        await expect(sidebar.itemRow('hit-a')).toBeVisible({ timeout: 30_000 });
        await expect(sidebar.itemRow('hit-b')).toBeVisible();
        await expect(sidebar.itemRow('hit-c')).toBeVisible();
      });

      await test.step('Collection menu "New Request" mounts the collection, then creates the request', async () => {
        await createRequestViaModal(page, 'CollectionA', 'hit-created');
        await expect.poll(() => fs.existsSync(path.join(collectionA, 'hit-created.bru')), { timeout: 20_000 }).toBe(true);
        await expect(sidebar.itemRow('hit-created')).toBeVisible();
      });

      await test.step('Request menu "Clone" mounts the collection, then clones the request', async () => {
        await cloneItem(page, 'hit-b');
        await expect.poll(() => countRequestFiles(collectionB), { timeout: 20_000 }).toBe(2);
        await expect(sidebar.itemRow('hit-b copy')).toBeVisible();
      });

      await test.step('Folder menu "Rename" mounts the collection, then renames the folder', async () => {
        await renameItemTo(page, 'grp-c', 'grp-c-renamed', 'folder');
        await expect.poll(() => fs.existsSync(path.join(collectionC, 'grp-c-renamed')), { timeout: 20_000 }).toBe(true);
        expect(fs.existsSync(path.join(collectionC, 'grp-c'))).toBe(false);
      });
    } finally {
      await closeElectronApp(app);
    }
  });
}
