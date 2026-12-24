import { test, expect, closeElectronApp } from '../../../../playwright';
import fs from 'fs';
import path from 'path';
import { clearSearchIndex, buildSidebarLocators } from '../../../../pages';
import { waitForReadyPage } from '../../../../utils';
import { initBruCollection } from '../../../../utils/data/bru-collection';
import { CACHE_MODES, initYmlCollection, writePreferences } from '../helpers';

for (const cacheMode of CACHE_MODES) {
  test(`[${cacheMode.label}] finds unmounted requests that have no name by their file name and shows nameless folders by their folder name`, async ({ launchElectronApp, createTmpDir }) => {
    test.setTimeout(120_000);
    const root = await createTmpDir(`search-nameless-${cacheMode.tag}`);
    const bruCollection = path.join(root, 'BruCollection');
    const ymlCollection = path.join(root, 'YmlCollection');
    initBruCollection(bruCollection, 'BruCollection');
    initYmlCollection(ymlCollection, 'YmlCollection');

    fs.writeFileSync(path.join(bruCollection, 'bru-nameless-request.bru'), 'meta {\n  type: http\n  seq: 1\n}\n\nget {\n  url: https://plain.example/one\n}\n');
    const bruFolder = path.join(bruCollection, 'bru-nameless-folder');
    fs.mkdirSync(bruFolder, { recursive: true });
    fs.writeFileSync(path.join(bruFolder, 'folder.bru'), 'meta {\n  seq: 1\n}\n');
    fs.writeFileSync(path.join(bruFolder, 'inner.bru'), 'meta {\n  name: inner\n  type: http\n  seq: 1\n}\n\nget {\n  url: https://plain.example/two\n}\n');
    // the yml parser lists a request without a name as "Untitled Request"
    fs.writeFileSync(path.join(ymlCollection, 'yml-nameless-request.yml'), 'info:\n  type: http\n  seq: 1\n\nhttp:\n  method: GET\n  url: https://plain.example/three\n');

    const userDataPath = await createTmpDir(`search-nameless-userdata-${cacheMode.tag}`);
    writePreferences(userDataPath, [bruCollection, ymlCollection], cacheMode.enabled);

    const app = await launchElectronApp({ userDataPath });
    const page = await waitForReadyPage(app);
    await clearSearchIndex(page);
    const sidebar = buildSidebarLocators(page);

    try {
      await sidebar.searchToggle().click();
      for (const [query, rowName] of [['bru-nameless-request', 'bru-nameless-request'], ['inner', 'bru-nameless-folder'], ['untitled request', 'Untitled Request']]) {
        await test.step(`finds "${rowName}" by "${query}"`, async () => {
          await sidebar.searchInput().fill(query);
          await expect(sidebar.itemRow(rowName)).toBeVisible({ timeout: 30_000 });
        });
      }
    } finally {
      await closeElectronApp(app);
    }
  });
}
