import { test, expect, closeElectronApp } from '../../../../playwright';
import path from 'path';
import fs from 'fs';
import { buildSidebarLocators } from '../../../../pages';
import { SELECT_MODIFIER } from '../../../../pages/environment/environment';
import { initBruCollection, writeBruFolder, writeBruRequest } from '../../../../utils/data/bru-collection';
import { CACHE_MODES, launchWithUnmountedCollections } from '../helpers';

for (const cacheMode of CACHE_MODES.filter((mode) => mode.enabled)) {
  test(`[${cacheMode.label}] drags multi-selected search results onto an unmounted collection`, async ({ launchElectronApp, createTmpDir }) => {
    test.setTimeout(120_000);
    const root = await createTmpDir(`search-move-multi-${cacheMode.tag}`);
    const collectionA = path.join(root, 'CollectionA');
    const collectionC = path.join(root, 'CollectionC');
    initBruCollection(collectionA, 'CollectionA');
    initBruCollection(collectionC, 'CollectionC');
    writeBruRequest(collectionA, 'hit-a1', { seq: 1 });
    writeBruRequest(collectionA, 'hit-a2', { seq: 2 });
    writeBruRequest(collectionC, 'hit-c', { seq: 1 });

    const { app, page } = await launchWithUnmountedCollections(
      { launchElectronApp, createTmpDir },
      'search-move-multi',
      cacheMode,
      [collectionA, collectionC]
    );
    const sidebar = buildSidebarLocators(page);

    try {
      await test.step('Search shows results from both unmounted collections', async () => {
        await sidebar.searchToggle().click();
        await sidebar.searchInput().fill('hit');
        await expect(sidebar.itemRow('hit-a1')).toBeVisible({ timeout: 30_000 });
        await expect(sidebar.itemRow('hit-c')).toBeVisible();
      });

      await test.step('Dragging two selected requests onto CollectionC mounts both collections and moves both files', async () => {
        await sidebar.itemRow('hit-a1').click({ modifiers: [SELECT_MODIFIER] });
        await sidebar.itemRow('hit-a2').click({ modifiers: [SELECT_MODIFIER] });
        await expect(sidebar.itemRow('hit-a1')).toHaveAttribute('data-selected', 'true');
        await expect(sidebar.itemRow('hit-a2')).toHaveAttribute('data-selected', 'true');

        await sidebar.itemRow('hit-a2').dragTo(sidebar.collectionRow('CollectionC'));

        await expect.poll(() => ['hit-a1.bru', 'hit-a2.bru'].every((file) => fs.existsSync(path.join(collectionC, file))), { timeout: 20_000 }).toBe(true);
        expect(fs.existsSync(path.join(collectionA, 'hit-a1.bru'))).toBe(false);
        expect(fs.existsSync(path.join(collectionA, 'hit-a2.bru'))).toBe(false);
      });
    } finally {
      await closeElectronApp(app);
    }
  });

  test(`[${cacheMode.label}] drags a search result into a folder of an unmounted collection`, async ({ launchElectronApp, createTmpDir }) => {
    test.setTimeout(120_000);
    const root = await createTmpDir(`search-move-folder-${cacheMode.tag}`);
    const collectionA = path.join(root, 'CollectionA');
    const collectionB = path.join(root, 'CollectionB');
    initBruCollection(collectionA, 'CollectionA');
    initBruCollection(collectionB, 'CollectionB');
    writeBruRequest(collectionA, 'hit-a1', { seq: 1 });
    const folderB = writeBruFolder(collectionB, 'grp', 1);
    writeBruRequest(folderB, 'hit-b1', { seq: 1 });

    const { app, page } = await launchWithUnmountedCollections(
      { launchElectronApp, createTmpDir },
      'search-move-folder',
      cacheMode,
      [collectionA, collectionB]
    );
    const sidebar = buildSidebarLocators(page);

    try {
      await test.step('Search shows results from both unmounted collections', async () => {
        await sidebar.searchToggle().click();
        await sidebar.searchInput().fill('hit');
        await expect(sidebar.itemRow('hit-a1')).toBeVisible({ timeout: 30_000 });
        await expect(sidebar.itemRow('hit-b1')).toBeVisible();
      });

      await test.step('Dragging hit-a1 into folder grp mounts both collections and moves the file', async () => {
        await sidebar.itemRow('hit-a1').dragTo(sidebar.folder('grp'));

        await expect.poll(() => fs.existsSync(path.join(folderB, 'hit-a1.bru')), { timeout: 20_000 }).toBe(true);
        expect(fs.existsSync(path.join(collectionA, 'hit-a1.bru'))).toBe(false);
      });
    } finally {
      await closeElectronApp(app);
    }
  });
}
