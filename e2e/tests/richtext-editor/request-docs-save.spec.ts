import { test, expect } from '../../playwright';
import { buildCommonLocators, openRequest, saveRequest, selectRequestPaneTab } from '../../pages';

test.describe('Rich Text Editor - Request Docs Save', () => {
  test('TC-6462: Request Docs opens in Rich Text and Ctrl+S keeps the text preserved on mode switching', { tag: '@sanity' }, async ({ pageWithUserData: page }) => {
    const locators = buildCommonLocators(page);
    const prosemirror = locators.docs.proseMirror();
    const docsText = 'Rich Text sanity check: this line should stay after saving';

    await openRequest(page, 'richtext-docs', 'docs-req');
    await selectRequestPaneTab(page, 'Docs');

    await test.step('Selecting Edit option opens the docs in Rich Text mode', async () => {
      await locators.docs.editToggle().click();

      await expect(locators.docs.toolbarBtn('Bold')).toBeVisible();
    });

    await test.step('Typed text shows in the editor', async () => {
      await prosemirror.click();
      await expect(prosemirror).toBeFocused();
      await page.keyboard.type(docsText);

      await expect(prosemirror).toContainText(docsText);
    });

    await saveRequest(page);

    await test.step('Text is kept after saving', async () => {
      await expect(prosemirror).toContainText(docsText);
    });

    await test.step('Switching back to Preview and then again to Edit mode preserves the saved content in Rich Text', async () => {
      await locators.docs.editToggle().click();
      await locators.docs.modeSwitchDocs().waitFor({ state: 'hidden' });
      await locators.docs.editToggle().click();

      await expect(locators.docs.toolbarBtn('Bold')).toBeVisible();
      await expect(prosemirror).toContainText(docsText);
    });
  });
});
