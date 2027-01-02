import { test, expect, closeElectronApp } from '../../../../playwright';
import path from 'path';
import fs from 'fs';
import {
  buildDropdownLocators,
  buildModalLocators,
  buildSidebarLocators,
  cloneItem,
  openCollectionActionsMenu,
  openItemActionsMenu,
  waitForCollectionMount
} from '../../../../pages';
import { buildSearchLocators, hoverUntilTooltip } from '../../../../pages/sidebar/search';
import { buildToastLocators } from '../../../../pages/app-shell/toast';
import { SELECT_MODIFIER } from '../../../../pages/environment/environment';
import {
  failCollectionMounts,
  holdCollectionMounts,
  releaseCollectionMounts,
  restoreCollectionMounts,
  shownInFolderPaths,
  stubShowItemInFolder
} from '../../../../utils';
import { writeBruFolder, writeBruRequest } from '../../../../utils/data/bru-collection';
import { buildCollections, CACHE_MODES, countRequestFiles, launchWithUnmountedCollections, mountingTooltip } from '../helpers';

for (const cacheMode of CACHE_MODES.filter((mode) => mode.enabled)) {
  test(`[${cacheMode.label}] a failed mount drops the waiting action, shows an error and re-enables the menus`, async ({ launchElectronApp, createTmpDir }) => {
    test.setTimeout(150_000);
    const root = await createTmpDir(`search-mount-failure-${cacheMode.tag}`);
    const collections = buildCollections(root, ['FailCol', 'RowCol', 'DropSource', 'DropTarget'], (dir, name) => {
      writeBruRequest(dir, `hit-${name.toLowerCase()}`, { seq: 1 });
      writeBruRequest(dir, `other-${name.toLowerCase()}`, { seq: 2 });
    });

    const { app, page } = await launchWithUnmountedCollections({ launchElectronApp, createTmpDir }, 'search-mount-failure', cacheMode, Object.values(collections));
    const sidebar = buildSidebarLocators(page);
    const dropdown = buildDropdownLocators(page);
    const toast = buildToastLocators(page);
    const failedToast = () => toast.byMessage('Failed to mount collection');

    try {
      await test.step('Mount DropSource, then search', async () => {
        await sidebar.collection('DropSource').click();
        await waitForCollectionMount(page, 'DropSource');
        await sidebar.searchToggle().click();
        await sidebar.searchInput().fill('hit');
        await expect(sidebar.itemRow('hit-failcol')).toBeVisible({ timeout: 30_000 });
        await expect(sidebar.itemRow('other-failcol')).toHaveCount(0);
      });

      await test.step('A failed mount shows an error, skips the waiting Clone and re-enables the menus', async () => {
        await failCollectionMounts(app);
        await holdCollectionMounts(app);
        await openItemActionsMenu(page, 'hit-failcol');
        await dropdown.item('Clone').click();
        await expect(sidebar.rowMenu('hit-failcol').trigger()).toHaveAttribute('aria-disabled', 'true');
        await expect(sidebar.rowMenu('FailCol', 'collection').trigger()).toHaveAttribute('aria-disabled', 'true');

        await releaseCollectionMounts(app);
        await expect(failedToast()).toBeVisible({ timeout: 20_000 });
        await expect(sidebar.rowMenu('hit-failcol').trigger()).not.toHaveAttribute('aria-disabled');
        await expect(sidebar.rowMenu('FailCol', 'collection').trigger()).not.toHaveAttribute('aria-disabled');
        expect(countRequestFiles(collections.FailCol)).toBe(2);
        await expect(sidebar.itemRow('hit-failcol')).toBeVisible();
        await expect(sidebar.itemRow('other-failcol')).toHaveCount(0);
      });

      await test.step('Once mounts work again, the same action mounts the collection and runs', async () => {
        await restoreCollectionMounts(app);
        await expect(failedToast()).toHaveCount(0, { timeout: 15_000 });
        await openItemActionsMenu(page, 'hit-failcol');
        await dropdown.item('Clone').click();
        await expect.poll(() => countRequestFiles(collections.FailCol), { timeout: 20_000 }).toBe(3);
        await expect(sidebar.itemRow('other-failcol')).toHaveCount(0);
      });

      await test.step('Outside search, a failed mount from a collection row click shows an error and no items', async () => {
        await sidebar.searchClear().click();
        await failCollectionMounts(app);
        await sidebar.collection('RowCol').click();
        await expect(failedToast()).toBeVisible({ timeout: 20_000 });
        await expect(sidebar.itemRow('hit-rowcol')).toHaveCount(0);
        await restoreCollectionMounts(app);
        await expect(failedToast()).toHaveCount(0, { timeout: 15_000 });
      });

      await test.step('Outside search, a failed mount of the drop target shows an error and moves nothing', async () => {
        await failCollectionMounts(app);
        await sidebar.itemRow('hit-dropsource').dragTo(sidebar.collectionRow('DropTarget'));
        await expect(failedToast()).toBeVisible({ timeout: 20_000 });
        expect(fs.existsSync(path.join(collections.DropSource, 'hit-dropsource.bru'))).toBe(true);
        expect(fs.existsSync(path.join(collections.DropTarget, 'hit-dropsource.bru'))).toBe(false);
        await restoreCollectionMounts(app);
      });
    } finally {
      await closeElectronApp(app);
    }
  });

  test(`[${cacheMode.label}] menus of a mounting collection stay blocked, and other actions drop the waiting one`, async ({ launchElectronApp, createTmpDir }) => {
    test.setTimeout(240_000);
    const root = await createTmpDir(`search-mount-wait-edges-${cacheMode.tag}`);
    const waitingNames = ['WaitInfo', 'WaitShow', 'WaitCollapse', 'WaitDrag', 'WaitBulk', 'WaitPlain'];
    const collections = buildCollections(root, ['Blocked', 'Mounted', 'MoveTarget', 'NoMount', ...waitingNames], (dir, name) => {
      const lower = name.toLowerCase();
      if (name === 'Blocked') {
        writeBruRequest(writeBruFolder(dir, 'grp-blocked', 1), 'hit-blocked-in-folder', { seq: 1 });
        writeBruRequest(dir, 'hit-blocked-one', { seq: 2 });
        writeBruRequest(dir, 'hit-blocked-two', { seq: 3 });
      } else if (name === 'Mounted') {
        writeBruRequest(dir, 'hit-mounted', { seq: 1 });
        writeBruRequest(dir, 'hit-mounted-drag', { seq: 2 });
        writeBruRequest(dir, 'hit-mounted-bulk-one', { seq: 3 });
        writeBruRequest(dir, 'hit-mounted-bulk-two', { seq: 4 });
      } else {
        writeBruRequest(dir, `hit-${lower}`, { seq: 1 });
      }
      writeBruRequest(dir, `other-${lower}`, { seq: 9 });
    });

    const { app, page } = await launchWithUnmountedCollections({ launchElectronApp, createTmpDir }, 'search-mount-wait-edges', cacheMode, Object.values(collections));
    const sidebar = buildSidebarLocators(page);
    const search = buildSearchLocators(page);
    const dropdown = buildDropdownLocators(page);
    const modal = buildModalLocators(page);

    const startWaitingClone = async (name: string) => {
      await holdCollectionMounts(app);
      await openItemActionsMenu(page, `hit-${name.toLowerCase()}`);
      await dropdown.item('Clone').click();
      await expect(sidebar.rowMenu(name, 'collection').trigger()).toHaveAttribute('aria-disabled', 'true');
    };

    let barrierClones = 0;
    const expectWaitingCloneDropped = async (name: string) => {
      await releaseCollectionMounts(app);
      await waitForCollectionMount(page, name);
      await expect(sidebar.rowMenu(name, 'collection').trigger()).not.toHaveAttribute('aria-disabled');
      await cloneItem(page, 'hit-mounted');
      barrierClones += 1;
      await expect(sidebar.itemRow('hit-mounted copy')).toHaveCount(barrierClones);
      expect(countRequestFiles(collections[name])).toBe(2);
    };

    try {
      await test.step('Mount Mounted and MoveTarget, then search', async () => {
        for (const name of ['Mounted', 'MoveTarget']) {
          await sidebar.collection(name).click();
          await waitForCollectionMount(page, name);
        }
        await sidebar.searchToggle().click();
        await sidebar.searchInput().fill('hit');
        await expect(sidebar.itemRow('hit-blocked-one')).toBeVisible({ timeout: 30_000 });
        for (const name of waitingNames) {
          await expect(sidebar.itemRow(`hit-${name.toLowerCase()}`)).toBeVisible({ timeout: 30_000 });
        }
        await expect(sidebar.itemRow('other-blocked')).toHaveCount(0);
      });

      await test.step('While a collection mounts, its collection and folder menus are disabled and show the tooltip', async () => {
        await holdCollectionMounts(app);
        await openItemActionsMenu(page, 'hit-blocked-one');
        await dropdown.item('Clone').click();

        await expect(sidebar.rowMenu('Blocked', 'collection').trigger()).toHaveAttribute('aria-disabled', 'true');
        await hoverUntilTooltip(page, sidebar.collectionRow('Blocked'), sidebar.rowMenu('Blocked', 'collection').trigger(), mountingTooltip('Blocked'));

        await sidebar.searchInput().hover();
        await expect(search.tooltip(mountingTooltip('Blocked'))).toBeHidden();

        await expect(sidebar.rowMenu('grp-blocked').trigger()).toHaveAttribute('aria-disabled', 'true');
        await hoverUntilTooltip(page, sidebar.itemRow('grp-blocked'), sidebar.rowMenu('grp-blocked').trigger(), mountingTooltip('Blocked'));
      });

      await test.step('While a collection mounts, right-clicking its collection, folder or a multi-selection opens no menu', async () => {
        await sidebar.collectionRow('Blocked').click({ button: 'right' });
        await expect(sidebar.rowMenu('Blocked', 'collection').item('clone')).toBeHidden();
        await sidebar.itemRow('grp-blocked').click({ button: 'right' });
        await expect(sidebar.rowMenu('grp-blocked').item('new-request')).toBeHidden();

        await sidebar.itemRow('hit-blocked-one').click({ modifiers: [SELECT_MODIFIER] });
        await sidebar.itemRow('hit-blocked-two').click({ modifiers: [SELECT_MODIFIER] });
        await expect(sidebar.itemRow('hit-blocked-two')).toHaveAttribute('data-selected', 'true');
        await sidebar.itemRow('hit-blocked-two').click({ button: 'right' });
        await expect(dropdown.item('Delete')).toBeHidden();
        await sidebar.itemRow('hit-blocked-one').click({ modifiers: [SELECT_MODIFIER] });
        await sidebar.itemRow('hit-blocked-two').click({ modifiers: [SELECT_MODIFIER] });
        await expect(sidebar.itemRow('hit-blocked-two')).not.toHaveAttribute('data-selected', 'true');

        await releaseCollectionMounts(app);
        await expect.poll(() => countRequestFiles(collections.Blocked), { timeout: 20_000 }).toBe(4);
        await expect(sidebar.itemRow('hit-blocked-one copy')).toBeVisible({ timeout: 20_000 });
        await expect(sidebar.rowMenu('Blocked', 'collection').trigger()).not.toHaveAttribute('aria-disabled');
      });

      await test.step('Info on a request of another collection opens its dialog and drops the waiting action', async () => {
        await startWaitingClone('WaitInfo');
        await openItemActionsMenu(page, 'hit-nomount');
        await dropdown.item('Info').click();
        await expect(modal.byTitle('Info')).toBeVisible();
        await modal.closeButton().click();
        await expect(modal.any()).toHaveCount(0);
        await expectWaitingCloneDropped('WaitInfo');
      });

      await test.step('Show in folder on a request of another collection reveals its file and drops the waiting action', async () => {
        await stubShowItemInFolder(app);
        await startWaitingClone('WaitShow');
        await openItemActionsMenu(page, 'hit-nomount');
        await sidebar.rowMenu('hit-nomount').item('show-in-folder').click();
        await expect.poll(() => shownInFolderPaths(app)).toEqual([path.join(collections.NoMount, 'hit-nomount.bru')]);
        await expectWaitingCloneDropped('WaitShow');
      });

      await test.step('Collapse on another collection drops the waiting action', async () => {
        await startWaitingClone('WaitCollapse');
        await openCollectionActionsMenu(page, 'NoMount');
        await dropdown.item('Collapse').click();
        await expectWaitingCloneDropped('WaitCollapse');
      });

      await test.step('A drag-drop between mounted collections runs at once and drops the waiting action', async () => {
        await startWaitingClone('WaitDrag');
        await sidebar.itemRow('hit-mounted-drag').dragTo(sidebar.collectionRow('MoveTarget'));
        await expect.poll(() => fs.existsSync(path.join(collections.MoveTarget, 'hit-mounted-drag.bru')), { timeout: 20_000 }).toBe(true);
        await expectWaitingCloneDropped('WaitDrag');
      });

      await test.step('A bulk Delete in a mounted collection runs at once and drops the waiting action', async () => {
        await startWaitingClone('WaitBulk');
        await sidebar.itemRow('hit-mounted-bulk-one').click({ modifiers: [SELECT_MODIFIER] });
        await sidebar.itemRow('hit-mounted-bulk-two').click({ modifiers: [SELECT_MODIFIER] });
        await sidebar.itemRow('hit-mounted-bulk-two').click({ button: 'right' });
        await dropdown.item('Delete').click();
        await modal.button('Delete').click();
        await expect.poll(() => ['hit-mounted-bulk-one.bru', 'hit-mounted-bulk-two.bru'].some((file) => fs.existsSync(path.join(collections.Mounted, file))), { timeout: 20_000 }).toBe(false);
        await expectWaitingCloneDropped('WaitBulk');
      });

      await test.step('A menu action after search is cleared drops the waiting action', async () => {
        await startWaitingClone('WaitPlain');
        await sidebar.searchClear().click();
        await expect(sidebar.itemRow('other-mounted')).toBeVisible();
        await cloneItem(page, 'other-mounted');
        await expect(sidebar.itemRow('other-mounted copy')).toHaveCount(1);
        await releaseCollectionMounts(app);
        await waitForCollectionMount(page, 'WaitPlain');
        await cloneItem(page, 'other-mounted');
        await expect(sidebar.itemRow('other-mounted copy')).toHaveCount(2);
        expect(countRequestFiles(collections.WaitPlain)).toBe(2);
      });
    } finally {
      await closeElectronApp(app);
    }
  });
}
