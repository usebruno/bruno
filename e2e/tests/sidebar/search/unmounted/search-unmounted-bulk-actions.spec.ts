import { test, expect, closeElectronApp } from '../../../../playwright';
import path from 'path';
import fs from 'fs';
import { buildSidebarLocators, buildDropdownLocators, buildModalLocators } from '../../../../pages';
import { SELECT_MODIFIER } from '../../../../pages/environment/environment';
import { initBruCollection, writeBruRequest } from '../../../../utils/data/bru-collection';
import { CACHE_MODES, launchWithUnmountedCollections } from '../helpers';

for (const cacheMode of CACHE_MODES.filter((mode) => mode.enabled)) {
  test(`[${cacheMode.label}] runs multi-select actions on search results of unmounted collections`, async ({ launchElectronApp, createTmpDir }) => {
    test.setTimeout(120_000);
    const root = await createTmpDir(`search-bulk-actions-${cacheMode.tag}`);
    const collectionA = path.join(root, 'CollectionA');
    const collectionB = path.join(root, 'CollectionB');
    const collectionC = path.join(root, 'CollectionC');
    initBruCollection(collectionA, 'CollectionA');
    initBruCollection(collectionB, 'CollectionB');
    initBruCollection(collectionC, 'CollectionC');
    writeBruRequest(collectionA, 'hit-a1', { seq: 1 });
    writeBruRequest(collectionA, 'hit-a2', { seq: 2 });
    writeBruRequest(collectionA, 'other-a', { seq: 3 });
    writeBruRequest(collectionB, 'hit-b', { seq: 1 });
    writeBruRequest(collectionC, 'hit-c', { seq: 1 });

    const { app, page } = await launchWithUnmountedCollections(
      { launchElectronApp, createTmpDir },
      'search-bulk-actions',
      cacheMode,
      [collectionA, collectionB, collectionC]
    );
    const sidebar = buildSidebarLocators(page);
    const dropdown = buildDropdownLocators(page);
    const modal = buildModalLocators(page);

    try {
      await test.step('Search shows results from all three unmounted collections', async () => {
        await sidebar.searchToggle().click();
        await sidebar.searchInput().fill('hit');
        await expect(sidebar.itemRow('hit-a1')).toBeVisible({ timeout: 30_000 });
        await expect(sidebar.itemRow('hit-b')).toBeVisible();
        await expect(sidebar.itemRow('hit-c')).toBeVisible();
      });

      await test.step('Bulk Delete on two requests mounts the collection, then deletes both and keeps the unselected request', async () => {
        await sidebar.itemRow('hit-a1').click({ modifiers: [SELECT_MODIFIER] });
        await sidebar.itemRow('hit-a2').click({ modifiers: [SELECT_MODIFIER] });
        await expect(sidebar.itemRow('hit-a1')).toHaveAttribute('data-selected', 'true');
        await expect(sidebar.itemRow('hit-a2')).toHaveAttribute('data-selected', 'true');

        await sidebar.itemRow('hit-a2').click({ button: 'right' });
        await dropdown.item('Delete').click();
        const deleteModal = modal.byTitle('Delete Requests');
        await expect(deleteModal).toBeVisible();
        await expect(deleteModal.getByText('2 requests')).toBeVisible();
        await modal.button('Delete').click();

        await expect.poll(() => ['hit-a1.bru', 'hit-a2.bru'].some((file) => fs.existsSync(path.join(collectionA, file))), { timeout: 20_000 }).toBe(false);
        expect(fs.existsSync(path.join(collectionA, 'other-a.bru'))).toBe(true);
      });

      await test.step('Bulk Remove Selected on two unmounted collections removes both from the sidebar and keeps their files', async () => {
        await sidebar.collection('CollectionB').click({ modifiers: [SELECT_MODIFIER] });
        await sidebar.collection('CollectionC').click({ modifiers: [SELECT_MODIFIER] });
        await expect(sidebar.collectionRow('CollectionB')).toHaveAttribute('data-selected', 'true');
        await expect(sidebar.collectionRow('CollectionC')).toHaveAttribute('data-selected', 'true');

        await sidebar.collectionRow('CollectionC').click({ button: 'right' });
        await dropdown.item('Remove Selected').click();
        await expect(modal.byTitle('Remove Collections')).toBeVisible();
        await modal.button('Remove All').click();

        await expect(sidebar.collectionRow('CollectionB')).toHaveCount(0);
        await expect(sidebar.collectionRow('CollectionC')).toHaveCount(0);
        expect(fs.existsSync(path.join(collectionB, 'hit-b.bru'))).toBe(true);
      });
    } finally {
      await closeElectronApp(app);
    }
  });
}
