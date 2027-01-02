import { test, expect, closeElectronApp } from '../../../../playwright';
import path from 'path';
import { buildSidebarLocators } from '../../../../pages';
import { buildSearchLocators } from '../../../../pages/sidebar/search';
import { initBruCollection, writeBruFolder, writeBruRequest } from '../../../../utils/data/bru-collection';
import { CACHE_MODES, launchWithUnmountedCollections, parseMatchCount } from '../helpers';

for (const cacheMode of CACHE_MODES.filter((mode) => mode.enabled)) {
  test(`[${cacheMode.label}] matches and counts only requests, and highlights only request names`, async ({ launchElectronApp, createTmpDir }) => {
    test.setTimeout(120_000);
    const root = await createTmpDir(`search-requests-only-${cacheMode.tag}`);
    const collection = path.join(root, 'PaymentsLedger');
    initBruCollection(collection, 'PaymentsLedger');
    const matchingFolder = writeBruFolder(collection, 'payments-folder', 1);
    writeBruRequest(matchingFolder, 'payments-refund', { seq: 1, url: 'https://api.example/r1' });
    const otherFolder = writeBruFolder(collection, 'other-folder', 2);
    writeBruRequest(otherFolder, 'unrelated', { seq: 1, url: 'https://api.example/r2' });
    writeBruRequest(collection, 'lookup', { seq: 1, url: 'https://payments.example/lookup' });
    writeBruRequest(collection, 'health', { seq: 2, url: 'https://api.example/health' });
    writeBruRequest(collection, 'payments-both', { seq: 3, url: 'https://payments.example/both' });

    const { app, page } = await launchWithUnmountedCollections({ launchElectronApp, createTmpDir }, 'search-requests-only', cacheMode, [collection]);
    const sidebar = buildSidebarLocators(page);
    const search = buildSearchLocators(page);

    try {
      await sidebar.searchToggle().click();

      await test.step('Lists and counts only requests whose name or url matches, counting a name and url match once', async () => {
        await sidebar.searchInput().fill('payments');
        await expect(sidebar.itemRow('payments-refund')).toBeVisible({ timeout: 30_000 });
        await expect(sidebar.itemRow('lookup')).toBeVisible();
        await expect(sidebar.itemRow('payments-folder')).toBeVisible();
        await expect(sidebar.itemRow('other-folder')).toHaveCount(0);
        await expect(sidebar.itemRow('unrelated')).toHaveCount(0);
        await expect(sidebar.itemRow('health')).toHaveCount(0);
        await expect(sidebar.itemRow('payments-both')).toHaveCount(1);
        await expect.poll(async () => parseMatchCount(await sidebar.searchMatchCount().textContent())).toBe(3);
      });

      await test.step('Highlights the match in request names but not in folder or collection names', async () => {
        await expect(search.highlightedMatch(sidebar.itemRow('payments-refund'))).toHaveText('payments');
        await expect(search.highlightedMatch(sidebar.itemRow('payments-folder'))).toHaveCount(0);
        await expect(search.highlightedMatch(sidebar.collectionRow('PaymentsLedger'))).toHaveCount(0);
      });

      await test.step('A folder name alone is not a match', async () => {
        await sidebar.searchInput().fill('other-folder');
        await expect(sidebar.itemRow('payments-refund')).toHaveCount(0);
        await expect(sidebar.itemRow('other-folder')).toHaveCount(0);
        await expect(sidebar.collectionRow('PaymentsLedger')).toHaveCount(0);
      });

      await test.step('A collection name alone is not a match', async () => {
        await sidebar.searchInput().fill('payments');
        await expect(sidebar.collectionRow('PaymentsLedger')).toBeVisible();
        await sidebar.searchInput().fill('ledger');
        await expect(sidebar.itemRow('payments-refund')).toHaveCount(0);
        await expect(sidebar.collectionRow('PaymentsLedger')).toHaveCount(0);
      });
    } finally {
      await closeElectronApp(app);
    }
  });
}
