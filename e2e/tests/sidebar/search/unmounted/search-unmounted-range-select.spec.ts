import { test, expect, closeElectronApp } from '../../../../playwright';
import path from 'path';
import { buildSidebarLocators, collapseFolder } from '../../../../pages';
import { initBruCollection, writeBruFolder, writeBruRequest } from '../../../../utils/data/bru-collection';
import { CACHE_MODES, launchWithUnmountedCollections } from '../helpers';

for (const cacheMode of CACHE_MODES.filter((mode) => mode.enabled)) {
  test(`[${cacheMode.label}] Shift selects a range across mounted and unmounted search results`, async ({ launchElectronApp, createTmpDir }) => {
    test.setTimeout(120_000);
    const root = await createTmpDir(`search-range-select-${cacheMode.tag}`);
    const collectionA = path.join(root, 'CollectionA');
    const collectionB = path.join(root, 'CollectionB');
    initBruCollection(collectionA, 'CollectionA');
    initBruCollection(collectionB, 'CollectionB');
    writeBruRequest(collectionA, 'hit-a1', { seq: 1 });
    writeBruRequest(collectionA, 'hit-a2', { seq: 2 });
    writeBruRequest(collectionA, 'other-a', { seq: 3 });
    const folderB = writeBruFolder(collectionB, 'grp', 1);
    writeBruRequest(folderB, 'hit-b1', { seq: 1 });
    writeBruRequest(collectionB, 'hit-b2', { seq: 2 });

    const { app, page } = await launchWithUnmountedCollections(
      { launchElectronApp, createTmpDir },
      'search-range-select',
      cacheMode,
      [collectionA, collectionB]
    );
    const sidebar = buildSidebarLocators(page);
    const rows = {
      'hit-a1': sidebar.itemRow('hit-a1'),
      'hit-a2': sidebar.itemRow('hit-a2'),
      'CollectionB': sidebar.collectionRow('CollectionB'),
      'grp': sidebar.itemRow('grp'),
      'hit-b1': sidebar.itemRow('hit-b1'),
      'hit-b2': sidebar.itemRow('hit-b2')
    };
    const expectSelection = async (selected: (keyof typeof rows)[]) => {
      for (const [name, row] of Object.entries(rows)) {
        if (selected.includes(name as keyof typeof rows)) {
          await expect(row).toHaveAttribute('data-selected', 'true');
        } else if (await row.count()) {
          await expect(row).not.toHaveAttribute('data-selected', 'true');
        }
      }
    };

    try {
      await test.step('Mount CollectionA only, then search', async () => {
        await sidebar.collection('CollectionA').click();
        await expect(sidebar.itemRow('other-a')).toBeVisible({ timeout: 30_000 });
        await sidebar.searchToggle().click();
        await sidebar.searchInput().fill('hit');
        await expect(sidebar.itemRow('other-a')).toHaveCount(0);
        await expect(rows['hit-b1']).toBeVisible({ timeout: 30_000 });
        await expect(rows['hit-b2']).toBeVisible();
      });

      await test.step('Shift-click from mounted hit-a1 to unmounted hit-b2 selects every rendered row between them', async () => {
        await rows['hit-a1'].click();
        await rows['hit-b2'].click({ modifiers: ['Shift'] });
        await expectSelection(['hit-a1', 'hit-a2', 'CollectionB', 'grp', 'hit-b1', 'hit-b2']);
      });

      await test.step('Rows hidden under a folder collapsed during search are left out of the range', async () => {
        await collapseFolder(page, 'grp');
        await expect(rows['hit-b1']).toHaveCount(0);
        await rows['hit-a2'].click();
        await rows['hit-b2'].click({ modifiers: ['Shift'] });
        await expectSelection(['hit-a2', 'CollectionB', 'grp', 'hit-b2']);
      });
    } finally {
      await closeElectronApp(app);
    }
  });
}
