import { test, expect } from '../../../playwright';
import { buildCommonLocators, closeAllCollections, openCollectionInTerminal } from '../../../pages';
import { closeDevToolsConsole, closeTerminalSession, showTerminalSessionPath } from '../../../pages/app-shell/devtools';

const COLLECTION_NAME = 'Terminal Collection';
const COLLECTION_DIR = 'terminal-collection';

test.describe('Open collection in terminal', () => {
  test.afterEach(async ({ pageWithUserData: page }) => {
    await closeTerminalSession(page, COLLECTION_DIR);
    await closeDevToolsConsole(page);
    await closeAllCollections(page);
  });

  test('TC-2637 : should open a terminal session at the collection root path', { tag: '@sanity' }, async ({ pageWithUserData: page, collectionFixturePath }) => {
    const { devtools } = buildCommonLocators(page);
    const collectionRootPath = [collectionFixturePath!, COLLECTION_DIR].join('/');
    await openCollectionInTerminal(page, COLLECTION_NAME, COLLECTION_DIR);

    await test.step('A single selected terminal session runs in the collection root path', async () => {
      const session = devtools.terminalSessionByName(COLLECTION_DIR);
      await expect(session).toHaveCount(1);
      await expect(session).toHaveClass(/\bactive\b/);
      await showTerminalSessionPath(page, COLLECTION_DIR);
      await expect(devtools.terminalSessionPath()).toHaveText(collectionRootPath);
    });
  });
});
