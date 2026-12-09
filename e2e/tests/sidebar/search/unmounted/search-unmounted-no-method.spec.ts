import { test, expect, closeElectronApp } from '../../../../playwright';
import type { Page } from '@playwright/test';
import fs from 'fs';
import path from 'path';
import { clearSearchIndex, buildSidebarLocators } from '../../../../pages';
import { waitForReadyPage } from '../../../../utils';
import { initBruCollection, writeBruRequest } from '../../../../utils/data/bru-collection';
import { CACHE_MODES, initYmlCollection, writePreferences } from '../helpers';

// A request file with no HTTP verb leaves `request.method` unset, so search_index stores
// request_type NULL (rows.js `data?.request?.method || null`) and the window reads it back as undefined.
for (const cacheMode of CACHE_MODES) {
  test(`[${cacheMode.label}] finds unmounted requests that have no method without breaking search`, async ({ launchElectronApp, createTmpDir }) => {
    test.setTimeout(120_000);
    const root = await createTmpDir(`search-no-method-${cacheMode.tag}`);
    const bruCollection = path.join(root, 'BruCollection');
    const ymlCollection = path.join(root, 'YmlCollection');
    initBruCollection(bruCollection, 'BruCollection');
    initYmlCollection(ymlCollection, 'YmlCollection');

    // control request with a method, so the list proves search keeps working around the method-less ones
    writeBruRequest(bruCollection, 'bru-with-method', { seq: 1, url: 'https://plain.example/control' });
    // meta + body only: no verb block, so no method and no url
    fs.writeFileSync(
      path.join(bruCollection, 'bru-no-method.bru'),
      'meta {\n  name: bru-no-method\n  type: http\n  seq: 2\n}\n\nbody:json {\n  {}\n}\n'
    );
    // verb block missing but url reachable through the yml http block
    fs.writeFileSync(
      path.join(ymlCollection, 'yml-no-method.yml'),
      'info:\n  name: yml-no-method\n  type: http\n  seq: 1\n\nhttp:\n  url: https://no-method.example/yml\n'
    );

    const userDataPath = await createTmpDir(`search-no-method-userdata-${cacheMode.tag}`);
    writePreferences(userDataPath, [bruCollection, ymlCollection], cacheMode.enabled);

    const pageErrors: string[] = [];
    const trackPageErrors = (win: Page) => win.on('pageerror', (error) => pageErrors.push(error.message));

    const { app, page } = await test.step('Launch the app and clear the search index', async () => {
      const electronApp = await launchElectronApp({ userDataPath });
      // listen on every window from launch, so startup errors are caught too
      electronApp.windows().forEach(trackPageErrors);
      electronApp.on('window', trackPageErrors);
      const readyPage = await waitForReadyPage(electronApp);
      await clearSearchIndex(readyPage);
      return { app: electronApp, page: readyPage };
    });
    const sidebar = buildSidebarLocators(page);

    try {
      await sidebar.searchToggle().click();

      await test.step('finds method-less requests by name', async () => {
        for (const name of ['bru-no-method', 'yml-no-method']) {
          await sidebar.searchInput().fill(name);
          await expect(sidebar.itemRow(name)).toBeVisible({ timeout: 30_000 });
        }
      });

      await test.step('finds a method-less request by url', async () => {
        // start from the bru row (no url), then a URL query must switch the visible result
        await sidebar.searchInput().fill('bru-no-method');
        await expect(sidebar.itemRow('bru-no-method')).toBeVisible({ timeout: 30_000 });
        await sidebar.searchInput().fill('no-method.example');
        await expect(sidebar.itemRow('yml-no-method')).toBeVisible({ timeout: 30_000 });
        await expect(sidebar.itemRow('bru-no-method')).toHaveCount(0);
      });

      await test.step('re-reads the method-less rows from the search index', async () => {
        await sidebar.searchInput().fill('no-method');
        await expect(sidebar.itemRow('bru-no-method')).toBeVisible({ timeout: 30_000 });
        await expect(sidebar.itemRow('yml-no-method')).toBeVisible();
        await expect(sidebar.itemRow('bru-with-method')).toHaveCount(0);
      });

      await test.step('still finds requests that have a method', async () => {
        await sidebar.searchInput().fill('bru-with-method');
        await expect(sidebar.itemRow('bru-with-method')).toBeVisible({ timeout: 30_000 });
      });

      expect(pageErrors).toEqual([]);
    } finally {
      await closeElectronApp(app);
    }
  });
}
