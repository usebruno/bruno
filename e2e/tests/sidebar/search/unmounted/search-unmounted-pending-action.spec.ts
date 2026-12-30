import { test, expect, closeElectronApp } from '../../../../playwright';
import {
  buildDropdownLocators,
  buildModalLocators,
  buildSidebarLocators,
  cloneItem,
  openItemActionsMenu,
  waitForCollectionMount
} from '../../../../pages';
import { hoverUntilTooltip } from '../../../../pages/sidebar/search';
import { holdCollectionMounts, releaseCollectionMounts } from '../../../../utils';
import { writeBruRequest } from '../../../../utils/data/bru-collection';
import { buildCollections, CACHE_MODES, countRequestFiles, launchWithUnmountedCollections, mountingTooltip } from '../helpers';

for (const cacheMode of CACHE_MODES.filter((mode) => mode.enabled)) {
  test(`[${cacheMode.label}] runs search result actions after mount, blocks mounting collections and lets the latest action win`, async ({ launchElectronApp, createTmpDir }) => {
    test.setTimeout(180_000);
    const root = await createTmpDir(`search-pending-action-${cacheMode.tag}`);
    const collections = buildCollections(root, ['CollectionA', 'CollectionB', 'CollectionC', 'CollectionD', 'CollectionE'], (dir, name) => {
      writeBruRequest(dir, `hit-${name.slice(-1).toLowerCase()}`, { seq: 1 });
    });
    writeBruRequest(collections.CollectionA, 'hit-second-a', { seq: 2 });

    const { app, page } = await launchWithUnmountedCollections(
      { launchElectronApp, createTmpDir },
      'search-pending-action',
      cacheMode,
      Object.values(collections)
    );
    const sidebar = buildSidebarLocators(page);
    const dropdown = buildDropdownLocators(page);
    const modal = buildModalLocators(page);
    const renameModal = modal.byTitle('Rename Request');

    try {
      await test.step('Mount CollectionB only, then search', async () => {
        await sidebar.collection('CollectionB').click();
        await waitForCollectionMount(page, 'CollectionB');
        await sidebar.searchToggle().click();
        await sidebar.searchInput().fill('hit');
        for (const name of ['hit-a', 'hit-second-a', 'hit-b', 'hit-c', 'hit-d', 'hit-e']) {
          await expect(sidebar.itemRow(name)).toBeVisible({ timeout: 30_000 });
        }
      });

      await test.step('Rename on a request of an unmounted collection opens its modal only after the mount finishes', async () => {
        await holdCollectionMounts(app);
        await openItemActionsMenu(page, 'hit-a');
        await dropdown.item('Rename').click();
        await expect(sidebar.rowMenu('hit-second-a').trigger()).toHaveAttribute('aria-disabled', 'true');
        await expect(renameModal).toHaveCount(0);

        await releaseCollectionMounts(app);
        await expect(renameModal).toBeVisible({ timeout: 20_000 });
        await modal.button('Cancel').click();
        await expect(renameModal).toHaveCount(0);
      });

      await test.step('While a collection mounts, its menus are disabled with a loading tooltip and open nothing on click or right-click, and other collections\' menus stay enabled', async () => {
        await holdCollectionMounts(app);
        await openItemActionsMenu(page, 'hit-c');
        await dropdown.item('Clone').click();

        await expect(sidebar.rowMenu('hit-c').trigger()).toHaveAttribute('aria-disabled', 'true');
        await expect(sidebar.rowMenu('CollectionC', 'collection').trigger()).toHaveAttribute('aria-disabled', 'true');
        await hoverUntilTooltip(page, sidebar.itemRow('hit-c'), sidebar.rowMenu('hit-c').trigger(), mountingTooltip('CollectionC'));

        await sidebar.rowMenu('hit-c').trigger().click({ force: true });
        await expect(sidebar.rowMenu('hit-c').item('clone')).toBeHidden();
        await sidebar.itemRow('hit-c').click({ button: 'right' });
        await expect(sidebar.rowMenu('hit-c').item('clone')).toBeHidden();

        await expect(sidebar.rowMenu('hit-d').trigger()).not.toHaveAttribute('aria-disabled');
        await expect(sidebar.rowMenu('hit-b').trigger()).not.toHaveAttribute('aria-disabled');
      });

      await test.step('An action on a mounted collection runs at once and drops the waiting one', async () => {
        await cloneItem(page, 'hit-b');
        await expect(sidebar.itemRow('hit-b copy')).toHaveCount(1);
        expect(countRequestFiles(collections.CollectionB)).toBe(2);

        await releaseCollectionMounts(app);
        await waitForCollectionMount(page, 'CollectionC');
        await expect(sidebar.rowMenu('hit-c').trigger()).not.toHaveAttribute('aria-disabled');
        await cloneItem(page, 'hit-b');
        await expect(sidebar.itemRow('hit-b copy')).toHaveCount(2);
        expect(countRequestFiles(collections.CollectionB)).toBe(3);
        expect(countRequestFiles(collections.CollectionC)).toBe(1);
      });

      await test.step('Actions on two mounting collections: both are blocked, and only the latest one runs', async () => {
        await holdCollectionMounts(app);
        await openItemActionsMenu(page, 'hit-d');
        await dropdown.item('Clone').click();
        await openItemActionsMenu(page, 'hit-e');
        await dropdown.item('Clone').click();
        await expect(sidebar.rowMenu('hit-d').trigger()).toHaveAttribute('aria-disabled', 'true');
        await expect(sidebar.rowMenu('hit-e').trigger()).toHaveAttribute('aria-disabled', 'true');

        await releaseCollectionMounts(app);
        await expect.poll(() => countRequestFiles(collections.CollectionE), { timeout: 20_000 }).toBe(2);
        await expect(sidebar.itemRow('hit-e copy')).toBeVisible();
        await waitForCollectionMount(page, 'CollectionD');
        await cloneItem(page, 'hit-b');
        await expect(sidebar.itemRow('hit-b copy')).toHaveCount(3);
        expect(countRequestFiles(collections.CollectionD)).toBe(1);
      });
    } finally {
      await closeElectronApp(app);
    }
  });
}
