import { test, expect, closeElectronApp } from '../../../../playwright';
import path from 'path';
import { clearSearchIndex, buildSidebarLocators } from '../../../../pages';
import { waitForReadyPage } from '../../../../utils';
import { initBruCollection, writeBruRequest } from '../../../../utils/data/bru-collection';
import { CACHE_MODES, writePreferences } from '../helpers';

for (const cacheMode of CACHE_MODES) {
  test(`[${cacheMode.label}] a file added between two searches shows up when the query is extended`, async ({ launchElectronApp, createTmpDir }) => {
    test.setTimeout(120_000);
    const root = await createTmpDir(`search-freshness-${cacheMode.tag}`);
    const collection = path.join(root, 'FreshCollection');
    initBruCollection(collection, 'FreshCollection');
    writeBruRequest(collection, 'fresh-needle-alpha', { seq: 1 });

    const userDataPath = await createTmpDir(`search-freshness-userdata-${cacheMode.tag}`);
    writePreferences(userDataPath, [collection], cacheMode.enabled);

    const app = await launchElectronApp({ userDataPath });
    const page = await waitForReadyPage(app);
    await clearSearchIndex(page);
    const sidebar = buildSidebarLocators(page);

    try {
      await test.step('search narrows to the one existing match', async () => {
        await sidebar.searchToggle().click();
        await sidebar.searchInput().fill('fresh-needle');
        await expect(sidebar.itemRow('fresh-needle-alpha')).toBeVisible({ timeout: 30_000 });
      });

      await test.step('a new matching file is created on disk', async () => {
        writeBruRequest(collection, 'fresh-needle-beta', { seq: 2 });
      });

      await test.step('extending the query finds the new file without clearing the search box', async () => {
        const queries = ['fresh-needle-b', 'fresh-needle-be'];
        let attempt = 0;
        await expect(async () => {
          await sidebar.searchInput().fill(queries[attempt % queries.length]);
          attempt += 1;
          await expect(sidebar.itemRow('fresh-needle-beta')).toBeVisible({ timeout: 3_000 });
        }).toPass({ timeout: 30_000 });
      });
    } finally {
      await closeElectronApp(app);
    }
  });
}
