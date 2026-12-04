import { test, expect, closeElectronApp } from '../../../../playwright';
import path from 'path';
import { clearSearchIndex, buildSidebarLocators, buildCommonLocators, buildCollectionTreeLocators } from '../../../../pages';
import {
  waitForReadyPage
} from '../../../../utils';
import { startRowPoller, stopRowPoller } from '../../../../pages/sidebar/search';
import { initBruCollection, writeBruRequest } from '../../../../utils/data/bru-collection';
import { CACHE_MODES, writePreferences } from '../helpers';

const SIZES = [
  { label: 'small', requestCount: 3 },
  { label: 'large', requestCount: 200 }
];

for (const cacheMode of CACHE_MODES) {
  for (const size of SIZES) {
    test(`[${cacheMode.label}] [${size.label}] sidebar never blanks while mounting from a search result`, async ({ launchElectronApp, createTmpDir }, testInfo) => {
      test.setTimeout(120_000);
      const tag = `${cacheMode.tag}-${size.label}`;
      const root = await createTmpDir(`search-continuity-${tag}`);
      const collection = path.join(root, 'ContinuityA');
      initBruCollection(collection, 'ContinuityA');
      writeBruRequest(collection, 'continuity-hit', { seq: 1, url: 'https://continuity.example/hit' });
      for (let i = 2; i <= size.requestCount; i += 1) {
        writeBruRequest(collection, `filler-${i}`, { seq: i, url: `https://filler.example/${i}` });
      }

      const userDataPath = await createTmpDir(`search-continuity-userdata-${tag}`);
      writePreferences(userDataPath, [collection], cacheMode.enabled);

      const app = await launchElectronApp({ userDataPath });
      const page = await waitForReadyPage(app);
      await clearSearchIndex(page);
      const sidebar = buildSidebarLocators(page);
      const scroller = sidebar.collectionsScroller();
      const tree = buildCollectionTreeLocators(page);

      try {
        await test.step('find the unmounted request by search', async () => {
          await sidebar.searchToggle().click();
          await sidebar.searchInput().fill('continuity-hit');
          await expect(sidebar.itemRow('continuity-hit')).toBeVisible({ timeout: 30_000 });
        });

        await test.step('open the result and keep the row rendered while the collection mounts', async () => {
          await startRowPoller(scroller, 'continuity-hit', 'ContinuityA');
          await sidebar.itemRow('continuity-hit').click();
          await expect(buildCommonLocators(page).tabs.activeRequestTab().filter({ hasText: 'continuity-hit' })).toBeVisible();
          await expect(tree.collection.loadingSpinner('ContinuityA')).toHaveCount(0, { timeout: 30_000 });
          // recovery: the row is visible again after mount finishes
          await expect(sidebar.itemRow('continuity-hit')).toBeVisible();

          const rowSamples = await stopRowPoller(page);
          await testInfo.attach('row-samples', { body: JSON.stringify(rowSamples, null, 2), contentType: 'application/json' });

          const missing = rowSamples.filter((sample) => !sample.hasItem);
          expect(missing, `rendered rows lost 'continuity-hit' after the click: ${JSON.stringify(rowSamples)}`).toEqual([]);
        });
      } finally {
        await closeElectronApp(app);
      }
    });
  }
}
