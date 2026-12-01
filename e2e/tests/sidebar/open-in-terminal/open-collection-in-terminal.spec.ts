import path from 'path';
import { test, expect } from '../../../playwright';
import { buildCommonLocators, closeAllCollections, openCollection, openCollectionInTerminal } from '../../../pages';
import { closeDevToolsConsole, closeTerminalSession, showTerminalSessionPath } from '../../../pages/app-shell/devtools';

const COLLECTION_NAME = 'Terminal Collection';
// Terminal sessions are named after the last segment of their working directory.
const COLLECTION_DIR = 'terminal-collection';

test.describe('Open collection in terminal', () => {
  test.afterEach(async ({ pageWithUserData: page }) => {
    await closeTerminalSession(page, COLLECTION_DIR);
    await closeDevToolsConsole(page);
    await closeAllCollections(page);
  });

  test('TC-2637 : should open a terminal session at the collection root path', { tag: '@sanity' }, async ({ pageWithUserData: page, collectionFixturePath }) => {
    const { devtools, sidebar } = buildCommonLocators(page);
    const collectionRootPath = path.join(collectionFixturePath!, COLLECTION_DIR);

    await test.step('Open the fixture collection', async () => {
      await openCollection(page, COLLECTION_NAME);
      await expect(sidebar.collection(COLLECTION_NAME)).toBeVisible();
    });

    await test.step('Select "Open in Terminal" from the collection actions menu', async () => {
      await openCollectionInTerminal(page, COLLECTION_NAME, COLLECTION_DIR);
    });

    await test.step('The devtools Terminal tab is open', async () => {
      await expect(devtools.header()).toBeVisible();
      await expect(devtools.terminalTab()).toHaveClass(/\bactive\b/);
    });

    await test.step('A single selected terminal session runs in the collection root path', async () => {
      const session = devtools.terminalSessionByName(COLLECTION_DIR);
      await expect(session).toHaveCount(1);
      await expect(session).toHaveClass(/\bactive\b/);

      await showTerminalSessionPath(page, COLLECTION_DIR);
      await expect(devtools.terminalSessionPath()).toHaveText(collectionRootPath);
    });
  });
});
