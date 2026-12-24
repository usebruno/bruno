import { test, expect, closeElectronApp, Locator } from '../../../../playwright';
import path from 'path';
import fs from 'fs';
import { buildDropdownLocators, buildModalLocators, buildSidebarLocators, waitForCollectionMount } from '../../../../pages';
import { SELECT_MODIFIER } from '../../../../pages/environment/environment';
import { writeBruRequest } from '../../../../utils/data/bru-collection';
import { buildCollections, CACHE_MODES, launchWithUnmountedCollections } from '../helpers';

const buildRequestCollections = (root: string, items: Record<string, string[]>) =>
  buildCollections(root, Object.keys(items), (dir, name) => {
    items[name].forEach((request, index) => writeBruRequest(dir, request, { seq: index + 1 }));
  });

const exists = (dir: string, request: string) => fs.existsSync(path.join(dir, `${request}.bru`));

const readSeq = (dir: string, request: string) => Number(fs.readFileSync(path.join(dir, `${request}.bru`), 'utf8').match(/seq: (\d+)/)?.[1]);

const orderBySeq = (dir: string, requests: string[]) => [...requests].sort((a, b) => readSeq(dir, a) - readSeq(dir, b));

const dropOnHalf = async (source: Locator, target: Locator, half: 'above' | 'below') => {
  const box = await target.boundingBox();
  if (!box) throw new Error('Drop target is not rendered');
  await source.dragTo(target, { targetPosition: { x: box.width / 2, y: half === 'above' ? 3 : box.height - 3 } });
};

for (const cacheMode of CACHE_MODES.filter((mode) => mode.enabled)) {
  test(`[${cacheMode.label}] runs Delete, Collapse and Remove on Shift range selections of search results`, async ({ launchElectronApp, createTmpDir }) => {
    test.setTimeout(150_000);
    const root = await createTmpDir(`search-range-bulk-${cacheMode.tag}`);
    const collections = buildRequestCollections(root, {
      RangeCol: ['hit-range-1', 'other-range', 'hit-range-2', 'hit-range-3'],
      ColB: ['hit-colb', 'other-colb'],
      ColC: ['hit-colc', 'other-colc']
    });

    const { app, page } = await launchWithUnmountedCollections({ launchElectronApp, createTmpDir }, 'search-range-bulk', cacheMode, Object.values(collections));
    const sidebar = buildSidebarLocators(page);
    const dropdown = buildDropdownLocators(page);
    const modal = buildModalLocators(page);

    try {
      await test.step('Search shows only the matching requests', async () => {
        await sidebar.searchToggle().click();
        await sidebar.searchInput().fill('hit');
        for (const name of ['hit-range-1', 'hit-range-2', 'hit-range-3', 'hit-colb', 'hit-colc']) {
          await expect(sidebar.itemRow(name)).toBeVisible({ timeout: 30_000 });
        }
        await expect(sidebar.itemRow('other-range')).toHaveCount(0);
      });

      await test.step('Delete on a Shift range deletes the shown requests and keeps the hidden one between them', async () => {
        await sidebar.itemRow('hit-range-1').click({ modifiers: [SELECT_MODIFIER] });
        await sidebar.itemRow('hit-range-3').click({ modifiers: ['Shift'] });
        for (const name of ['hit-range-1', 'hit-range-2', 'hit-range-3']) {
          await expect(sidebar.itemRow(name)).toHaveAttribute('data-selected', 'true');
        }

        await sidebar.itemRow('hit-range-3').click({ button: 'right' });
        await dropdown.item('Delete').click();
        const deleteModal = modal.byTitle('Delete Requests');
        await expect(deleteModal).toContainText('3 requests', { timeout: 20_000 });
        await modal.button('Delete').click();

        await expect.poll(() => ['hit-range-1', 'hit-range-2', 'hit-range-3'].some((name) => exists(collections.RangeCol, name)), { timeout: 20_000 }).toBe(false);
        expect(exists(collections.RangeCol, 'other-range')).toBe(true);
        await expect(sidebar.itemRow('other-range')).toHaveCount(0);
      });

      await test.step('Collapse on a Shift range from one collection row to the next offers no Delete and collapses both in search', async () => {
        await sidebar.collection('ColB').click({ modifiers: [SELECT_MODIFIER] });
        await sidebar.collection('ColC').click({ modifiers: ['Shift'] });
        await expect(sidebar.collectionRow('ColB')).toHaveAttribute('data-selected', 'true');
        await expect(sidebar.itemRow('hit-colb')).toHaveAttribute('data-selected', 'true');
        await expect(sidebar.collectionRow('ColC')).toHaveAttribute('data-selected', 'true');

        await sidebar.collectionRow('ColC').click({ button: 'right' });
        await expect(dropdown.item('Delete')).toBeHidden();
        await dropdown.item('Collapse Selected').click();

        await expect(sidebar.itemRow('hit-colb')).toHaveCount(0);
        await expect(sidebar.itemRow('hit-colc')).toHaveCount(0);
        await expect(sidebar.collectionRow('ColB')).toBeVisible();
      });

      await test.step('Remove Selected on a Shift range of collapsed collections removes both and keeps their files', async () => {
        await sidebar.collection('ColB').click({ modifiers: [SELECT_MODIFIER] });
        await sidebar.collection('ColC').click({ modifiers: ['Shift'] });
        await expect(sidebar.collectionRow('ColC')).toHaveAttribute('data-selected', 'true');

        await sidebar.collectionRow('ColC').click({ button: 'right' });
        await dropdown.item('Remove Selected').click();
        await expect(modal.byTitle('Remove Collections')).toBeVisible({ timeout: 20_000 });
        await modal.button('Remove All').click();

        await expect(sidebar.collectionRow('ColB')).toHaveCount(0);
        await expect(sidebar.collectionRow('ColC')).toHaveCount(0);
        expect(exists(collections.ColB, 'hit-colb')).toBe(true);
        expect(exists(collections.ColC, 'other-colc')).toBe(true);
      });
    } finally {
      await closeElectronApp(app);
    }
  });

  test(`[${cacheMode.label}] bulk Delete across unmounted collections, and across mounted and unmounted ones`, async ({ launchElectronApp, createTmpDir }) => {
    test.setTimeout(150_000);
    const root = await createTmpDir(`search-cross-bulk-${cacheMode.tag}`);
    const collections = buildRequestCollections(root, {
      MountedCol: ['hit-mountedcol', 'other-mountedcol'],
      UnmountedA: ['hit-unmounteda', 'other-unmounteda'],
      UnmountedB: ['other-unmountedb', 'hit-unmountedb'],
      UnmountedC: ['hit-unmountedc', 'other-unmountedc']
    });

    const { app, page } = await launchWithUnmountedCollections({ launchElectronApp, createTmpDir }, 'search-cross-bulk', cacheMode, Object.values(collections));
    const sidebar = buildSidebarLocators(page);
    const dropdown = buildDropdownLocators(page);
    const modal = buildModalLocators(page);

    const deleteSelected = async (names: string[]) => {
      for (const name of names) {
        await sidebar.itemRow(name).click({ modifiers: [SELECT_MODIFIER] });
        await expect(sidebar.itemRow(name)).toHaveAttribute('data-selected', 'true');
      }
      await sidebar.itemRow(names[names.length - 1]).click({ button: 'right' });
      await dropdown.item('Delete').click();
      await expect(modal.byTitle('Delete Requests')).toContainText(`${names.length} requests`, { timeout: 20_000 });
      await modal.button('Delete').click();
    };

    try {
      await test.step('Mount MountedCol, then search', async () => {
        await sidebar.collection('MountedCol').click();
        await waitForCollectionMount(page, 'MountedCol');
        await sidebar.searchToggle().click();
        await sidebar.searchInput().fill('hit');
        for (const name of ['hit-mountedcol', 'hit-unmounteda', 'hit-unmountedb', 'hit-unmountedc']) {
          await expect(sidebar.itemRow(name)).toBeVisible({ timeout: 30_000 });
        }
        await expect(sidebar.itemRow('other-mountedcol')).toHaveCount(0);
      });

      await test.step('Bulk Delete across two unmounted collections mounts both and deletes only the selected requests', async () => {
        await deleteSelected(['hit-unmounteda', 'hit-unmountedb']);
        await expect.poll(() => exists(collections.UnmountedA, 'hit-unmounteda') || exists(collections.UnmountedB, 'hit-unmountedb'), { timeout: 20_000 }).toBe(false);
        expect(exists(collections.UnmountedA, 'other-unmounteda')).toBe(true);
        expect(exists(collections.UnmountedB, 'other-unmountedb')).toBe(true);
        await expect(sidebar.itemRow('other-unmounteda')).toHaveCount(0);
      });

      await test.step('Bulk Delete across a mounted and an unmounted collection deletes only the selected requests', async () => {
        await deleteSelected(['hit-mountedcol', 'hit-unmountedc']);
        await expect.poll(() => exists(collections.MountedCol, 'hit-mountedcol') || exists(collections.UnmountedC, 'hit-unmountedc'), { timeout: 20_000 }).toBe(false);
        expect(exists(collections.MountedCol, 'other-mountedcol')).toBe(true);
        expect(exists(collections.UnmountedC, 'other-unmountedc')).toBe(true);
      });
    } finally {
      await closeElectronApp(app);
    }
  });

  test(`[${cacheMode.label}] drag reorders search results above and below, and moves a mounted request onto an unmounted collection`, async ({ launchElectronApp, createTmpDir }) => {
    test.setTimeout(150_000);
    const root = await createTmpDir(`search-drag-reorder-${cacheMode.tag}`);
    const collections = buildRequestCollections(root, {
      ReorderCol: ['hit-r1', 'other-r', 'hit-r2', 'hit-r3'],
      SourceMounted: ['hit-source', 'other-source'],
      TargetUnmounted: ['hit-target', 'other-target']
    });
    const reorderRequests = ['hit-r1', 'other-r', 'hit-r2', 'hit-r3'];

    const { app, page } = await launchWithUnmountedCollections({ launchElectronApp, createTmpDir }, 'search-drag-reorder', cacheMode, Object.values(collections));
    const sidebar = buildSidebarLocators(page);

    try {
      await test.step('Mount SourceMounted, then search', async () => {
        await sidebar.collection('SourceMounted').click();
        await waitForCollectionMount(page, 'SourceMounted');
        await sidebar.searchToggle().click();
        await sidebar.searchInput().fill('hit');
        for (const name of ['hit-r1', 'hit-r2', 'hit-r3', 'hit-source', 'hit-target']) {
          await expect(sidebar.itemRow(name)).toBeVisible({ timeout: 30_000 });
        }
        await expect(sidebar.itemRow('other-r')).toHaveCount(0);
      });

      await test.step('Dropping hit-r3 above hit-r1 mounts the collection and moves it first, keeping the hidden request in place', async () => {
        await dropOnHalf(sidebar.itemRow('hit-r3'), sidebar.itemRow('hit-r1'), 'above');
        await expect.poll(() => orderBySeq(collections.ReorderCol, reorderRequests), { timeout: 20_000 }).toEqual(['hit-r3', 'hit-r1', 'other-r', 'hit-r2']);
        await expect(sidebar.collectionItemNames('ReorderCol')).toHaveText(['hit-r3', 'hit-r1', 'hit-r2']);
        await expect(sidebar.itemRow('other-r')).toHaveCount(0);
      });

      await test.step('Dropping hit-r1 below hit-r2 moves it last', async () => {
        await dropOnHalf(sidebar.itemRow('hit-r1'), sidebar.itemRow('hit-r2'), 'below');
        await expect.poll(() => orderBySeq(collections.ReorderCol, reorderRequests), { timeout: 20_000 }).toEqual(['hit-r3', 'other-r', 'hit-r2', 'hit-r1']);
      });

      await test.step('Dragging a request of a mounted collection onto an unmounted collection mounts it, moves the file and shows the request in search', async () => {
        await sidebar.itemRow('hit-source').dragTo(sidebar.collectionRow('TargetUnmounted'));
        await expect.poll(() => exists(collections.SourceMounted, 'hit-source'), { timeout: 20_000 }).toBe(false);
        expect(exists(collections.TargetUnmounted, 'hit-source')).toBe(true);
        expect(exists(collections.SourceMounted, 'other-source')).toBe(true);
        expect(exists(collections.TargetUnmounted, 'other-target')).toBe(true);
        await expect(sidebar.itemRowIn('TargetUnmounted', 'hit-source')).toBeVisible({ timeout: 20_000 });
        await expect(sidebar.itemRowIn('SourceMounted', 'hit-source')).toHaveCount(0);
        await expect(sidebar.itemRow('other-target')).toHaveCount(0);
      });
    } finally {
      await closeElectronApp(app);
    }
  });
}
