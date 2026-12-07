import { test, expect } from '../../playwright';
import { buildCommonLocators, closeAllCollections, closeAllOpenTabs, openRequest, selectRequestPaneTab } from '../../pages';
import { editorSelectedText, selectWordInLine } from './actions';
import {
  modifier,
  pressShortcut,
  remapKeybinding,
  resetKeybindings
} from '../shortcuts/helpers';

// keybinding which is bound in Tiptap and also has a global handler (Cmd/Ctrl+B) should not trigger the global handler when docs is focused.
// keybinding which is not bound in Tiptap (Cmd/Ctrl+,) should still trigger the global handler when docs is focused.

// All tests in this file share one app, so the collection is closed once at the end.
test.afterAll(async ({ pageWithUserData: page }) => {
  await closeAllCollections(page);
});

test.describe('Rich Text Editor - Keyboard Shortcut Interop with Global Hotkeys', () => {
  test.beforeEach(async ({ pageWithUserData: page }) => {
    const locators = buildCommonLocators(page);
    await openRequest(page, 'richtext-docs', 'docs-req');
    await selectRequestPaneTab(page, 'Docs');
    await locators.docs.editToggle().click();
    await locators.docs.proseMirror().waitFor({ state: 'visible' });
  });

  test.afterEach(async ({ pageWithUserData: page }) => {
    await closeAllOpenTabs(page);
  });

  test('a shortcut Tiptap does not bind still reaches the global handler while docs is focused', async ({ pageWithUserData: page }) => {
    const locators = buildCommonLocators(page);
    const prosemirror = locators.docs.proseMirror();

    await test.step('Type into docs', async () => {
      await prosemirror.click();
      await page.keyboard.type('Some docs content');
    });

    await test.step('Open Preferences (Cmd/Ctrl+,) still fires — no Tiptap binding for it', async () => {
      await pressShortcut(page, modifier, 'Comma');
      await expect(locators.tabs.requestTab('Preferences')).toBeVisible();
    });
  });

  test('Cmd/Ctrl+N (no Tiptap binding) opens the New Request modal while docs is focused', async ({ pageWithUserData: page }) => {
    const locators = buildCommonLocators(page);
    const prosemirror = locators.docs.proseMirror();

    await test.step('Type into docs', async () => {
      await prosemirror.click();
      await page.keyboard.type('Some docs content');
    });

    await test.step('Cmd/Ctrl+N still opens the New Request modal', async () => {
      await pressShortcut(page, modifier, 'KeyN');
      const newRequestModal = locators.modal.byTitle('New Request');
      await expect(newRequestModal).toBeVisible();
      await locators.modal.closeButton().click();
    });
  });

  test('Cmd/Ctrl+Enter inside docs inserts a hard break, not the global Send Request shortcut', async ({ pageWithUserData: page }) => {
    // The fixture request already has a real URL (echo.usebruno.com), so a regression
    // (Send Request also firing) would be unambiguous.
    const locators = buildCommonLocators(page);
    const prosemirror = locators.docs.proseMirror();

    await test.step('Cmd/Ctrl+Enter inserts a hard break (Tiptap\'s HardBreak binding)', async () => {
      await prosemirror.click();
      await page.keyboard.type('Line one');
      // Mod-Enter is Tiptap's HardBreak binding and Bruno's global "Send Request" shortcut.
      await pressShortcut(page, modifier, 'Enter');
      await page.keyboard.type('Line two');

      // A hard break keeps both lines in the same paragraph. a real Enter
      // (new paragraph) would split them into two separate <p> elements.
      await expect(prosemirror.locator('p')).toHaveCount(1);
      await expect(prosemirror.locator('p br')).toHaveCount(1);
      await expect(prosemirror.locator('p')).toContainText('Line oneLine two');
    });

    await test.step('The global Send Request shortcut did not also fire', async () => {
      // The Send Request shortcut would have changed button text from Send to Cancel
      await expect(locators.request.sendButton()).toBeVisible();
      await expect(locators.request.sendButton()).not.toHaveAttribute('data-action', 'cancel');
      // check for response status code which will present if the request was sent
      await expect(locators.response.statusCode()).toHaveCount(0);
    });
  });

  test('typing the bare "b" key (no modifier) just inserts text', async ({ pageWithUserData: page }) => {
    const locators = buildCommonLocators(page);
    const prosemirror = locators.docs.proseMirror();

    await test.step('Type a bare "b"', async () => {
      await prosemirror.click();
      await page.keyboard.type('b');
    });

    await test.step('It is inserted as plain text, not bolded', async () => {
      await expect(prosemirror).toContainText('b');
      await expect(prosemirror.locator('strong')).toHaveCount(0);
    });
  });

  test('TC-6483: App shortcuts that Docs does not use still work while the cursor is inside Docs', { tag: '@sanity' }, async ({ pageWithUserData: page }) => {
    const locators = buildCommonLocators(page);
    const prosemirror = locators.docs.proseMirror();
    const newRequestModal = locators.modal.byTitle('New Request');

    await test.step('Typed text shows in the editor', async () => {
      await prosemirror.click();
      await page.keyboard.type('shortcut check');

      await expect(prosemirror).toContainText('shortcut check');
    });

    await test.step('Cmd/Ctrl+N opens the New Request dialog from inside the editor', async () => {
      await pressShortcut(page, modifier, 'KeyN');

      await expect(newRequestModal).toBeVisible();
    });

    await test.step('Esc closes the dialog and the caret goes back into the editor', async () => {
      await page.keyboard.press('Escape');
      await expect(newRequestModal).toBeHidden();

      await prosemirror.click();
      await expect(prosemirror).toBeFocused();
    });

    await test.step('Cmd/Ctrl+B bolds the selected word', async () => {
      await selectWordInLine(page, 'shortcut check', 'shortcut');
      await pressShortcut(page, modifier, 'KeyB');

      await expect(prosemirror.locator('strong')).toHaveText('shortcut');
    });

    await test.step('Cmd/Ctrl+Enter adds a line break and does not send the request', async () => {
      // Select the last word, then collapse the selection to the end of the line.
      await selectWordInLine(page, 'shortcut check', 'check');
      await page.keyboard.press('ArrowRight');
      // Wait for the editor to collapse the selection, otherwise Ctrl+Enter replaces "check" with the break.
      await expect.poll(() => editorSelectedText(page)).toBe('');
      await pressShortcut(page, modifier, 'Enter');

      // A break at the end of a line also gets ProseMirror's placeholder <br>, so skip that one.
      await expect(prosemirror.locator('p br:not(.ProseMirror-trailingBreak)')).toHaveCount(1);
      await expect(locators.request.sendButton()).not.toHaveAttribute('data-action', 'cancel');
      await expect(locators.response.statusCode()).toHaveCount(0);
    });

    await test.step('A bare "b" is typed as text and no shortcut fires', async () => {
      await page.keyboard.type('b');

      // The <br> adds no text, so the paragraph reads "shortcut checkb".
      await expect(prosemirror.locator('p')).toHaveText('shortcut checkb');
      await expect(prosemirror.locator('strong')).toHaveText('shortcut');
    });
  });
});

test.describe('Rich Text Editor - Keyboard Shortcut with Global Hotkeys (remapped)', () => {
  // we are remapping the preferences shortcuts which will store in keybindings.json.
  // now we need to use pageWithUserData so that other tests don't get affected by the remapping.

  test.afterEach(async ({ pageWithUserData: page }) => {
    await resetKeybindings(page);
    await closeAllOpenTabs(page);
  });

  test('a shortcut Tiptap does bind only runs the editor action, not a colliding global shortcut', async ({ pageWithUserData: page }) => {
    const locators = buildCommonLocators(page);
    const prosemirror = locators.docs.proseMirror();

    await test.step('Remap Open Preferences shortcut to Cmd/Ctrl+B which is same combo Tiptap Bold binds', async () => {
      await remapKeybinding(page, 'openPreferences', modifier, 'KeyB');
    });

    await openRequest(page, 'richtext-docs', 'docs-req');
    await selectRequestPaneTab(page, 'Docs');
    await locators.docs.editToggle().click();
    await prosemirror.waitFor({ state: 'visible' });

    await test.step('Select text in docs', async () => {
      await prosemirror.click();
      await page.keyboard.type('Hello World');
      await page.keyboard.down('Shift');
      for (let i = 0; i < 5; i++) {
        await page.keyboard.press('ArrowLeft');
      }
      await page.keyboard.up('Shift');
    });

    await test.step('Cmd/Ctrl+B only bolds the selection. it does not open Preferences', async () => {
      await pressShortcut(page, modifier, 'KeyB');
      await expect(prosemirror.locator('strong')).toHaveText('World');
      await expect(locators.tabs.requestTab('Preferences')).not.toBeVisible();
    });
  });
});
