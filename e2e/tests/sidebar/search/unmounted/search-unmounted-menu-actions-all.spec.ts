import { test, expect, closeElectronApp } from '../../../../playwright';
import path from 'path';
import fs from 'fs';
import {
  buildCollectionLocators,
  buildDropdownLocators,
  buildGenerateCodeLocators,
  buildModalLocators,
  buildRequestTabsLocators,
  buildSidebarLocators,
  copyItem,
  createRequestViaModal,
  openCollectionActionsMenu,
  openItemActionsMenu,
  pasteIntoCollection,
  pasteIntoFolder,
  renameCollectionFromMenu
} from '../../../../pages';
import {
  holdCollectionMounts,
  releaseCollectionMounts,
  shownInFolderPaths,
  stubShowItemInFolder
} from '../../../../utils';
import { writeBruFolder, writeBruRequest } from '../../../../utils/data/bru-collection';
import { buildCollections, CACHE_MODES, countRequestFiles, launchWithUnmountedCollections } from '../helpers';

const toPosix = (value: string) => value.split(path.sep).join('/');

for (const cacheMode of CACHE_MODES.filter((mode) => mode.enabled)) {
  test(`[${cacheMode.label}] request menu actions on search results of unmounted collections`, async ({ launchElectronApp, createTmpDir }) => {
    test.setTimeout(150_000);
    const root = await createTmpDir(`search-request-menu-${cacheMode.tag}`);
    const collections = buildCollections(root, ['DeleteCol', 'CopyCol', 'PasteCol', 'CodeCol', 'ExampleCol', 'RightClickCol', 'NoMountCol'], (dir, name) => {
      const parent = name === 'PasteCol' ? writeBruFolder(dir, 'paste-target', 1) : dir;
      if (name === 'RightClickCol') {
        writeBruRequest(parent, 'byurl-rightclickcol', { seq: 1, url: 'https://echo.usebruno.com/hit' });
      } else {
        writeBruRequest(parent, `hit-${name.toLowerCase()}`, { seq: 1 });
      }
      writeBruRequest(parent, `other-${name.toLowerCase()}`, { seq: 2 });
    });
    const matchingRequest = (name: string) => (name === 'RightClickCol' ? 'byurl-rightclickcol' : `hit-${name.toLowerCase()}`);

    const { app, page } = await launchWithUnmountedCollections({ launchElectronApp, createTmpDir }, 'search-request-menu', cacheMode, Object.values(collections));
    const sidebar = buildSidebarLocators(page);
    const dropdown = buildDropdownLocators(page);
    const modal = buildModalLocators(page);

    try {
      await test.step('Search shows only the matching request of every unmounted collection, by name or by URL', async () => {
        await sidebar.searchToggle().click();
        await sidebar.searchInput().fill('hit');
        for (const name of Object.keys(collections)) {
          await expect(sidebar.itemRow(matchingRequest(name))).toBeVisible({ timeout: 30_000 });
          await expect(sidebar.itemRow(`other-${name.toLowerCase()}`)).toHaveCount(0);
        }
      });

      await test.step('Delete mounts the collection, then deletes only the matching request', async () => {
        await openItemActionsMenu(page, 'hit-deletecol');
        await dropdown.item('Delete').click();
        await modal.button('Delete').click();
        await expect.poll(() => fs.existsSync(path.join(collections.DeleteCol, 'hit-deletecol.bru')), { timeout: 20_000 }).toBe(false);
        expect(fs.existsSync(path.join(collections.DeleteCol, 'other-deletecol.bru'))).toBe(true);
        await expect(sidebar.itemRow('other-deletecol')).toHaveCount(0);
      });

      await test.step('Copy mounts the collection, and Paste into a folder of another unmounted collection adds the request there', async () => {
        await copyItem(page, 'hit-copycol');
        await pasteIntoFolder(page, 'paste-target');
        await expect.poll(() => fs.existsSync(path.join(collections.PasteCol, 'paste-target', 'hit-copycol copy.bru')), { timeout: 20_000 }).toBe(true);
        await expect(sidebar.itemRow('hit-copycol copy')).toBeVisible({ timeout: 20_000 });
        await expect(sidebar.itemRow('other-pastecol')).toHaveCount(0);
        await expect(sidebar.itemRow('other-copycol')).toHaveCount(0);
      });

      await test.step('Generate Code mounts the collection, then opens the Generate Code dialog', async () => {
        await openItemActionsMenu(page, 'hit-codecol');
        await dropdown.item('Generate Code').click();
        await expect(buildGenerateCodeLocators(page).dialog()).toBeVisible({ timeout: 20_000 });
        await modal.closeButton().click();
        await expect(modal.any()).toHaveCount(0);
      });

      await test.step('Create Example mounts the collection, then opens the Create Response Example dialog', async () => {
        await openItemActionsMenu(page, 'hit-examplecol');
        await dropdown.item('Create Example').click();
        await expect(modal.byTitle('Create Response Example')).toBeVisible({ timeout: 20_000 });
        await modal.closeButton().click();
        await expect(modal.any()).toHaveCount(0);
      });

      await test.step('The right-click menu runs Clone on a URL-only match, and the clone matches too', async () => {
        await sidebar.itemRow('byurl-rightclickcol').click({ button: 'right' });
        await dropdown.item('Clone').click();
        await expect.poll(() => countRequestFiles(collections.RightClickCol), { timeout: 20_000 }).toBe(3);
        await expect(sidebar.itemRow('byurl-rightclickcol copy')).toBeVisible({ timeout: 20_000 });
        await expect(sidebar.itemRow('other-rightclickcol')).toHaveCount(0);
      });

      await test.step('Info opens its dialog and Show in folder reveals the request file, without mounting the collection', async () => {
        await stubShowItemInFolder(app);
        await holdCollectionMounts(app);

        await openItemActionsMenu(page, 'hit-nomountcol');
        await dropdown.item('Info').click();
        await expect(modal.byTitle('Info')).toBeVisible();
        await modal.closeButton().click();
        await expect(modal.any()).toHaveCount(0);

        await openItemActionsMenu(page, 'hit-nomountcol');
        await sidebar.rowMenu('hit-nomountcol').item('show-in-folder').click();
        await expect.poll(() => shownInFolderPaths(app)).toEqual([path.join(collections.NoMountCol, 'hit-nomountcol.bru')]);

        await expect(sidebar.rowMenu('hit-nomountcol').trigger()).not.toHaveAttribute('aria-disabled');
        await releaseCollectionMounts(app);
      });
    } finally {
      await closeElectronApp(app);
    }
  });

  test(`[${cacheMode.label}] folder menu actions on search results of unmounted collections`, async ({ launchElectronApp, createTmpDir }) => {
    test.setTimeout(150_000);
    const root = await createTmpDir(`search-folder-menu-${cacheMode.tag}`);
    const collections = buildCollections(root, ['NewReqCol', 'NewFolderCol', 'RunCol', 'SettingsCol', 'DeleteCol'], (dir, name) => {
      const folder = writeBruFolder(dir, `grp-${name.toLowerCase()}`, 1);
      writeBruRequest(folder, `hit-${name.toLowerCase()}`, { seq: 1 });
      writeBruRequest(folder, `misc-${name.toLowerCase()}`, { seq: 2 });
      writeBruRequest(dir, `loose-${name.toLowerCase()}`, { seq: 2 });
      if (name === 'DeleteCol') {
        writeBruRequest(writeBruFolder(dir, 'hit-decoy', 3), 'misc-decoy', { seq: 1 });
      }
    });

    const { app, page } = await launchWithUnmountedCollections({ launchElectronApp, createTmpDir }, 'search-folder-menu', cacheMode, Object.values(collections));
    const sidebar = buildSidebarLocators(page);
    const dropdown = buildDropdownLocators(page);
    const modal = buildModalLocators(page);
    const tabs = buildRequestTabsLocators(page);

    try {
      await test.step('Search shows each folder with only its hit, and hides a folder whose own name matches but holds no matching request', async () => {
        await sidebar.searchToggle().click();
        await sidebar.searchInput().fill('hit');
        for (const name of Object.keys(collections)) {
          await expect(sidebar.itemRow(`grp-${name.toLowerCase()}`)).toBeVisible({ timeout: 30_000 });
          await expect(sidebar.itemRow(`hit-${name.toLowerCase()}`)).toBeVisible();
          await expect(sidebar.itemRow(`misc-${name.toLowerCase()}`)).toHaveCount(0);
          await expect(sidebar.itemRow(`loose-${name.toLowerCase()}`)).toHaveCount(0);
        }
        await expect(sidebar.itemRow('hit-decoy')).toHaveCount(0);
      });

      await test.step('New Request mounts the collection, then creates the request in the folder', async () => {
        await createRequestViaModal(page, 'grp-newreqcol', 'created-request', { inFolder: true });
        await expect.poll(() => fs.existsSync(path.join(collections.NewReqCol, 'grp-newreqcol', 'created-request.bru')), { timeout: 20_000 }).toBe(true);
        await expect(sidebar.itemRow('hit-newreqcol')).toBeVisible();
        await expect(sidebar.itemRow('misc-newreqcol')).toHaveCount(0);
        await expect(sidebar.itemRow('loose-newreqcol')).toHaveCount(0);
      });

      await test.step('New Folder mounts the collection, then creates the subfolder, which stays hidden while it holds no match', async () => {
        await openItemActionsMenu(page, 'grp-newfoldercol');
        await dropdown.item('New Folder').click();
        await sidebar.newFolderModal.nameInput().fill('created-folder');
        await modal.button('Create').click();
        await expect.poll(() => fs.existsSync(path.join(collections.NewFolderCol, 'grp-newfoldercol', 'created-folder')), { timeout: 20_000 }).toBe(true);
        await expect(sidebar.itemRow('created-folder')).toHaveCount(0);
        await expect(sidebar.itemRow('misc-newfoldercol')).toHaveCount(0);
      });

      await test.step('Run mounts the collection, then opens the Collection Runner dialog', async () => {
        await openItemActionsMenu(page, 'grp-runcol');
        await dropdown.item('Run').click();
        await expect(modal.byTitle('Collection Runner')).toBeVisible({ timeout: 20_000 });
        await modal.closeButton().click();
        await expect(modal.any()).toHaveCount(0);
      });

      await test.step('Settings mounts the collection, then opens the folder settings tab', async () => {
        await openItemActionsMenu(page, 'grp-settingscol');
        await dropdown.item('Settings').click();
        await expect(tabs.folderTab('grp-settingscol')).toBeVisible({ timeout: 20_000 });
      });

      await test.step('Delete mounts the collection, then deletes the folder with its hidden request, and leaves the rest', async () => {
        await openItemActionsMenu(page, 'grp-deletecol');
        await dropdown.item('Delete').click();
        await modal.button('Delete').click();
        await expect.poll(() => fs.existsSync(path.join(collections.DeleteCol, 'grp-deletecol')), { timeout: 20_000 }).toBe(false);
        expect(fs.existsSync(path.join(collections.DeleteCol, 'loose-deletecol.bru'))).toBe(true);
        expect(fs.existsSync(path.join(collections.DeleteCol, 'hit-decoy', 'misc-decoy.bru'))).toBe(true);
        await expect(sidebar.itemRow('hit-decoy')).toHaveCount(0);
      });
    } finally {
      await closeElectronApp(app);
    }
  });

  test(`[${cacheMode.label}] collection menu actions on search results of unmounted collections`, async ({ launchElectronApp, createTmpDir }) => {
    test.setTimeout(150_000);
    const root = await createTmpDir(`search-collection-menu-${cacheMode.tag}`);
    const collections = buildCollections(root, ['SourceCol', 'RenameCol', 'SettingsCol', 'RunCol', 'NewFolderCol', 'PasteCol', 'RemoveCol', 'NoMountCol'], (dir, name) => {
      writeBruRequest(dir, `hit-${name.toLowerCase()}`, { seq: 1 });
      writeBruRequest(dir, `other-${name.toLowerCase()}`, { seq: 2 });
    });

    const { app, page } = await launchWithUnmountedCollections({ launchElectronApp, createTmpDir }, 'search-collection-menu', cacheMode, Object.values(collections));
    const sidebar = buildSidebarLocators(page);
    const dropdown = buildDropdownLocators(page);
    const modal = buildModalLocators(page);
    const tabs = buildRequestTabsLocators(page);
    const collectionLocators = buildCollectionLocators(page);

    try {
      await test.step('Search shows every unmounted collection with only its matching request', async () => {
        await sidebar.searchToggle().click();
        await sidebar.searchInput().fill('hit');
        for (const name of Object.keys(collections)) {
          await expect(sidebar.itemRow(`hit-${name.toLowerCase()}`)).toBeVisible({ timeout: 30_000 });
          await expect(sidebar.itemRow(`other-${name.toLowerCase()}`)).toHaveCount(0);
        }
      });

      await test.step('Rename mounts the collection, then renames it and keeps the search filter on its requests', async () => {
        await renameCollectionFromMenu(page, 'RenameCol', 'RenamedCol');
        await expect(sidebar.collectionRow('RenamedCol')).toBeVisible({ timeout: 20_000 });
        await expect(sidebar.itemRow('hit-renamecol')).toBeVisible();
        await expect(sidebar.itemRow('other-renamecol')).toHaveCount(0);
      });

      await test.step('Settings mounts the collection, then opens its settings tab', async () => {
        await openCollectionActionsMenu(page, 'SettingsCol');
        await dropdown.item('Settings').click();
        await expect(tabs.collectionSettingsTab()).toBeVisible({ timeout: 20_000 });
      });

      await test.step('Run mounts the collection, then opens its runner tab', async () => {
        await openCollectionActionsMenu(page, 'RunCol');
        await dropdown.item('Run').click();
        await expect(tabs.tabByName('Runner')).toBeVisible({ timeout: 20_000 });
      });

      await test.step('New Folder mounts the collection, then creates the folder', async () => {
        await openCollectionActionsMenu(page, 'NewFolderCol');
        await dropdown.item('New Folder').click();
        await sidebar.newFolderModal.nameInput().fill('created-folder');
        await modal.button('Create').click();
        await expect.poll(() => fs.existsSync(path.join(collections.NewFolderCol, 'created-folder')), { timeout: 20_000 }).toBe(true);
      });

      await test.step('Paste mounts the collection, then pastes the copied request', async () => {
        await copyItem(page, 'hit-sourcecol');
        await pasteIntoCollection(page, 'PasteCol');
        await expect.poll(() => fs.existsSync(path.join(collections.PasteCol, 'hit-sourcecol copy.bru')), { timeout: 20_000 }).toBe(true);
        await expect(sidebar.itemRow('hit-sourcecol copy')).toBeVisible({ timeout: 20_000 });
        await expect(sidebar.itemRow('other-pastecol')).toHaveCount(0);
      });

      await test.step('Remove mounts the collection, then removes it from the sidebar and keeps its files', async () => {
        await openCollectionActionsMenu(page, 'RemoveCol');
        await dropdown.item('Remove').click();
        await expect(collectionLocators.removeModal()).toBeVisible({ timeout: 20_000 });
        await collectionLocators.removeButton().click();
        await expect(sidebar.collectionRow('RemoveCol')).toHaveCount(0);
        expect(fs.existsSync(path.join(collections.RemoveCol, 'hit-removecol.bru'))).toBe(true);
        expect(fs.existsSync(path.join(collections.RemoveCol, 'other-removecol.bru'))).toBe(true);
      });

      await test.step('Show in folder reveals the collection folder, and neither it nor Collapse mounts the collection', async () => {
        await stubShowItemInFolder(app);
        await holdCollectionMounts(app);

        await openCollectionActionsMenu(page, 'NoMountCol');
        await sidebar.rowMenu('NoMountCol', 'collection').item('show-in-folder').click();
        await expect.poll(async () => (await shownInFolderPaths(app)).map(toPosix)).toEqual([toPosix(collections.NoMountCol)]);

        await openCollectionActionsMenu(page, 'NoMountCol');
        await dropdown.item('Collapse').click();
        await expect(sidebar.rowMenu('NoMountCol', 'collection').trigger()).not.toHaveAttribute('aria-disabled');
        await releaseCollectionMounts(app);
      });
    } finally {
      await closeElectronApp(app);
    }
  });
}
