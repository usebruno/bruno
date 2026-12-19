import { test, expect } from '../../playwright';
import {
  buildCommonLocators,
  closeAllCollections,
  createCollection,
  createRequest,
  focusCodeEditor,
  openPreRequestScriptEditor,
  typeSwissGermanAtShortcut,
  openCodeEditorJumpToLine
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
      await typeSwissGermanAtShortcut(page);
      await expect(editor).toContainText('@');
    });
  }

  await test.step('Open Jump to Line with the platform shortcut', async () => {
    await openCodeEditorJumpToLine(page);
    await expect(editor).toContainText('Jump to line:');
    await page.keyboard.press('Escape');
  });
});
