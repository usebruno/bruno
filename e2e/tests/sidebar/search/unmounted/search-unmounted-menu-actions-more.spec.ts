import { test, expect, closeElectronApp } from '../../../../playwright';
import path from 'path';
import fs from 'fs';
import {
  buildCommonLocators,
  buildDropdownLocators,
  buildModalLocators,
  buildRequestTabsLocators,
  buildSidebarLocators,
  cloneItem,
  copyItem,
  ignoreFolder,
  openCollectionActionsMenu,
  openItemActionsMenu,
  pasteIntoCollection,
  pasteIntoFolder
} from '../../../../pages';
import { buildDevToolsLocators } from '../../../../pages/app-shell/devtools';
import { writeBruFolder, writeBruRequest } from '../../../../utils/data/bru-collection';
import { buildCollections, CACHE_MODES, launchWithUnmountedCollections } from '../helpers';

const writeBruWebSocketRequest = (dir: string, name: string, url: string) => {
  fs.writeFileSync(
    path.join(dir, `${name}.bru`),
    `meta {\n  name: ${name}\n  type: ws\n  seq: 1\n}\n\nws {\n  url: ${url}\n  body: ws\n  auth: inherit\n}\n\nbody:ws {\n  name: message 1\n  type: json\n  content: '''\n    {\n      "foo": "bar"\n    }\n  '''\n}\n`
  );
};

for (const cacheMode of CACHE_MODES.filter((mode) => mode.enabled)) {
  test(`[${cacheMode.label}] more collection menu actions on search results of unmounted collections`, async ({ launchElectronApp, createTmpDir }) => {
    test.setTimeout(180_000);
    const root = await createTmpDir(`search-collection-menu-more-${cacheMode.tag}`);
    const collections = buildCollections(root, ['CloneCol', 'ShareCol', 'DocsCol', 'OpenApiCol', 'MockCol', 'MoveCol', 'AppCol', 'TerminalCol'], (dir, name) => {
      writeBruRequest(dir, `hit-${name.toLowerCase()}`, { seq: 1 });
      writeBruRequest(dir, `other-${name.toLowerCase()}`, { seq: 2 });
    });

    const { app, page } = await launchWithUnmountedCollections({ launchElectronApp, createTmpDir }, 'search-collection-menu-more', cacheMode, Object.values(collections));
    const sidebar = buildSidebarLocators(page);
    const dropdown = buildDropdownLocators(page);
    const modal = buildModalLocators(page);
    const tabs = buildRequestTabsLocators(page);
    const devtools = buildDevToolsLocators(page);

    const expectModalAfterMount = async (collectionName: string, menuLabel: string, modalTitle: string) => {
      await openCollectionActionsMenu(page, collectionName);
      await dropdown.item(menuLabel).click();
      await expect(modal.byTitle(modalTitle)).toBeVisible({ timeout: 20_000 });
      await modal.closeButton().click();
      await expect(modal.any()).toHaveCount(0);
      await expect(sidebar.itemRow(`other-${collectionName.toLowerCase()}`)).toHaveCount(0);
    };

    try {
      await test.step('Search shows every unmounted collection with only its matching request', async () => {
        await sidebar.searchToggle().click();
        await sidebar.searchInput().fill('hit');
        for (const name of Object.keys(collections)) {
          await expect(sidebar.itemRow(`hit-${name.toLowerCase()}`)).toBeVisible({ timeout: 30_000 });
          await expect(sidebar.itemRow(`other-${name.toLowerCase()}`)).toHaveCount(0);
        }
      });

      await test.step('Clone opens the Clone Collection dialog after the mount', async () => {
        await expectModalAfterMount('CloneCol', 'Clone', 'Clone Collection');
      });

      await test.step('Share opens the Share Collection dialog after the mount', async () => {
        await expectModalAfterMount('ShareCol', 'Share', 'Share Collection');
      });

      await test.step('Generate Docs opens the Generate Documentation dialog after the mount', async () => {
        await expectModalAfterMount('DocsCol', 'Generate Docs', 'Generate Documentation');
      });

      await test.step('Create Mock server opens its dialog after the mount', async () => {
        await expectModalAfterMount('MockCol', 'Create Mock server', 'Create Mock Server');
      });

      await test.step('Move into Workspace opens its dialog after the mount', async () => {
        await expectModalAfterMount('MoveCol', 'Move into Workspace', 'Move into Workspace');
      });

      await test.step('New App opens the New App dialog after the mount', async () => {
        await expectModalAfterMount('AppCol', 'New App', 'New App');
      });

      await test.step('OpenAPI opens the OpenAPI tab after the mount', async () => {
        await openCollectionActionsMenu(page, 'OpenApiCol');
        await dropdown.item('OpenAPI').click();
        await expect(tabs.tabByName('OpenAPI')).toBeVisible({ timeout: 20_000 });
        await expect(sidebar.itemRow('other-openapicol')).toHaveCount(0);
      });

      await test.step('Open in Terminal opens a terminal session for the collection after the mount', async () => {
        await openCollectionActionsMenu(page, 'TerminalCol');
        await sidebar.rowMenu('TerminalCol', 'collection').item('terminal').click();
        await expect(devtools.terminalSessionByName('TerminalCol')).toHaveCount(1, { timeout: 20_000 });
      });
    } finally {
      await closeElectronApp(app);
    }
  });

  test(`[${cacheMode.label}] more folder menu actions on search results of unmounted collections`, async ({ launchElectronApp, createTmpDir }) => {
    test.setTimeout(180_000);
    const root = await createTmpDir(`search-folder-menu-more-${cacheMode.tag}`);
    const collections = buildCollections(root, ['FolderCloneCol', 'FolderCopyCol', 'PasteTargetCol', 'FolderPasteCol', 'IgnoreCol', 'FolderAppCol', 'FolderTerminalCol'], (dir, name) => {
      const lower = name.toLowerCase();
      const folder = writeBruFolder(dir, `grp-${lower}`, 1);
      writeBruRequest(folder, `hit-${lower}`, { seq: 1 });
      writeBruRequest(folder, `misc-${lower}`, { seq: 2 });
      writeBruRequest(dir, `loose-${lower}`, { seq: 2 });
    });

    const { app, page } = await launchWithUnmountedCollections({ launchElectronApp, createTmpDir }, 'search-folder-menu-more', cacheMode, Object.values(collections));
    const sidebar = buildSidebarLocators(page);
    const dropdown = buildDropdownLocators(page);
    const modal = buildModalLocators(page);
    const devtools = buildDevToolsLocators(page);
    const fileIn = (collectionName: string, ...segments: string[]) => fs.existsSync(path.join(collections[collectionName], ...segments));

    try {
      await test.step('Search shows each matching folder and hides the non-matching requests', async () => {
        await sidebar.searchToggle().click();
        await sidebar.searchInput().fill('hit');
        for (const name of Object.keys(collections)) {
          await expect(sidebar.itemRow(`grp-${name.toLowerCase()}`)).toBeVisible({ timeout: 30_000 });
          await expect(sidebar.itemRow(`misc-${name.toLowerCase()}`)).toHaveCount(0);
          await expect(sidebar.itemRow(`loose-${name.toLowerCase()}`)).toHaveCount(0);
        }
      });

      await test.step('Clone on a folder mounts the collection and clones it with its hidden request', async () => {
        await cloneItem(page, 'grp-folderclonecol');
        await expect.poll(() => fileIn('FolderCloneCol', 'grp-folderclonecol copy', 'hit-folderclonecol.bru'), { timeout: 20_000 }).toBe(true);
        expect(fileIn('FolderCloneCol', 'grp-folderclonecol copy', 'misc-folderclonecol.bru')).toBe(true);
        await expect(sidebar.itemRow('grp-folderclonecol copy')).toBeVisible({ timeout: 20_000 });
        await expect(sidebar.itemRow('misc-folderclonecol')).toHaveCount(0);
      });

      await test.step('Copy on a folder, then Paste into another unmounted collection, copies it with its hidden request', async () => {
        await copyItem(page, 'grp-foldercopycol');
        await pasteIntoCollection(page, 'PasteTargetCol');
        await expect.poll(() => fileIn('PasteTargetCol', 'grp-foldercopycol copy', 'hit-foldercopycol.bru'), { timeout: 20_000 }).toBe(true);
        expect(fileIn('PasteTargetCol', 'grp-foldercopycol copy', 'misc-foldercopycol.bru')).toBe(true);
        await expect(sidebar.itemRow('grp-foldercopycol copy')).toBeVisible({ timeout: 20_000 });
        await expect(sidebar.itemRow('misc-foldercopycol')).toHaveCount(0);
      });

      await test.step('Paste on a folder of an unmounted collection adds the copied request there', async () => {
        await copyItem(page, 'hit-foldercopycol');
        await pasteIntoFolder(page, 'grp-folderpastecol');
        await expect.poll(() => fileIn('FolderPasteCol', 'grp-folderpastecol', 'hit-foldercopycol copy.bru'), { timeout: 20_000 }).toBe(true);
        await expect(sidebar.itemRow('hit-foldercopycol copy')).toBeVisible({ timeout: 20_000 });
        await expect(sidebar.itemRow('misc-folderpastecol')).toHaveCount(0);
      });

      await test.step('Ignore on a folder mounts the collection, then ignores the folder and keeps its files', async () => {
        await ignoreFolder(page, 'IgnoreCol', 'grp-ignorecol');
        await expect(sidebar.itemRow('grp-ignorecol')).toHaveCount(0);
        expect(JSON.parse(fs.readFileSync(path.join(collections.IgnoreCol, 'bruno.json'), 'utf8')).ignore).toContain('grp-ignorecol');
        expect(fileIn('IgnoreCol', 'grp-ignorecol', 'misc-ignorecol.bru')).toBe(true);
      });

      await test.step('New App on a folder opens the New App dialog after the mount', async () => {
        await openItemActionsMenu(page, 'grp-folderappcol');
        await dropdown.item('New App').click();
        await expect(modal.byTitle('New App')).toBeVisible({ timeout: 20_000 });
        await modal.closeButton().click();
        await expect(modal.any()).toHaveCount(0);
      });

      await test.step('Open in Terminal on a folder opens a terminal session for the folder after the mount', async () => {
        await openItemActionsMenu(page, 'grp-folderterminalcol');
        await sidebar.rowMenu('grp-folderterminalcol').item('open-terminal').click();
        await expect(devtools.terminalSessionByName('grp-folderterminalcol')).toHaveCount(1, { timeout: 20_000 });
      });
    } finally {
      await closeElectronApp(app);
    }
  });

  test(`[${cacheMode.label}] Run on a WebSocket search result of an unmounted collection connects after the mount`, async ({ launchElectronApp, createTmpDir }) => {
    test.setTimeout(120_000);
    const root = await createTmpDir(`search-ws-run-${cacheMode.tag}`);
    const collections = buildCollections(root, ['SocketCol'], (dir) => {
      writeBruWebSocketRequest(dir, 'hit-socket', 'ws://localhost:8081/ws/echo');
      writeBruRequest(dir, 'other-socket', { seq: 2 });
    });

    const { app, page } = await launchWithUnmountedCollections({ launchElectronApp, createTmpDir }, 'search-ws-run', cacheMode, Object.values(collections));
    const sidebar = buildSidebarLocators(page);
    const dropdown = buildDropdownLocators(page);
    const { websocket } = buildCommonLocators(page);

    try {
      await test.step('Search shows only the WebSocket request', async () => {
        await sidebar.searchToggle().click();
        await sidebar.searchInput().fill('hit');
        await expect(sidebar.itemRow('hit-socket')).toBeVisible({ timeout: 30_000 });
        await expect(sidebar.itemRow('other-socket')).toHaveCount(0);
      });

      await test.step('Run mounts the collection, then connects the WebSocket request', async () => {
        await openItemActionsMenu(page, 'hit-socket');
        await dropdown.item('Run').click();
        await sidebar.itemRow('hit-socket').click();
        await expect(websocket.messages().first()).toContainText('Connected to ws://', { timeout: 20_000 });
        await expect(sidebar.itemRow('other-socket')).toHaveCount(0);
      });
    } finally {
      await closeElectronApp(app);
    }
  });
}
