import { test, expect } from '../../playwright';
import {
  buildCommonLocators,
  closeAllCollections,
  createCollection,
  createRequest,
  focusCodeEditor,
  openPreRequestScriptEditor
} from '../../pages';

test.afterEach(async ({ page }) => {
  await closeAllCollections(page);
});

test('Jump to Line respects the platform shortcut and macOS Option text input', async ({ page, createTmpDir }) => {
  const collection = 'Jump to Line';
  const editorId = 'pre-request-script-editor';
  await createCollection(page, collection, await createTmpDir('jump-to-line'));
  await createRequest(page, 'Keyboard shortcuts', collection);
  await openPreRequestScriptEditor(page, editorId);
  await focusCodeEditor(page, editorId);
  const editor = buildCommonLocators(page).codeMirror.byTestId(editorId);

  if (process.platform === 'darwin') {
    await test.step('Type @ with Swiss German Option+G', async () => {
      // Supply the layout-specific text independently of the host input layout.
      const session = await page.context().newCDPSession(page);
      const key = { modifiers: 1, key: '@', code: 'KeyG', windowsVirtualKeyCode: 71 };
      await session.send('Input.dispatchKeyEvent', { ...key, type: 'keyDown', text: '@' });
      await session.send('Input.dispatchKeyEvent', { ...key, type: 'keyUp' });
      await session.detach();
      await expect(editor).toContainText('@');
    });
  }

  await test.step('Open Jump to Line with the platform shortcut', async () => {
    await page.keyboard.press(process.platform === 'darwin' ? 'Control+g' : 'Alt+g');
    await expect(editor).toContainText('Jump to line:');
    await page.keyboard.press('Escape');
  });
});
