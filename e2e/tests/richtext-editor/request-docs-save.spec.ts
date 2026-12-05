import { test, expect } from '../../playwright';
import { buildCommonLocators, closeAllCollections, openRequest, saveRequest, selectRequestPaneTab } from '../../pages';
import { getMarkdownSource } from './actions';

test.describe('Rich Text Editor - Request Docs Save', () => {
  test.afterEach(async ({ pageWithUserData: page }) => {
    await closeAllCollections(page);
  });

  test('TC-6462: Request Docs opens in Rich Text and Ctrl+S keeps the text', { tag: '@sanity' }, async ({ pageWithUserData: page }) => {
    const locators = buildCommonLocators(page);
    const prosemirror = locators.docs.proseMirror();
    const docsText = 'Rich Text sanity check: this line should stay after saving';

    await openRequest(page, 'richtext-docs', 'docs-req');
    await selectRequestPaneTab(page, 'Docs');

    await test.step('Edit opens the docs in Rich Text mode', async () => {
      await locators.docs.editToggle().click();

      await expect(locators.docs.modeSwitchActive()).toHaveText('Rich Text');
    });

    await test.step('Typed text shows in the editor', async () => {
      await prosemirror.click();
      await page.keyboard.type(docsText);

      await expect(prosemirror).toContainText(docsText);
    });

    await saveRequest(page);

    await test.step('Text is kept after saving', async () => {
      await expect(prosemirror).toContainText(docsText);
    });

    await test.step('Preview then Edit returns to Rich Text with the text', async () => {
      // Preview hides the mode switch; wait for that before clicking Edit again.
      await locators.docs.editToggle().click();
      await locators.docs.modeSwitchDocs().waitFor({ state: 'hidden' });
      await locators.docs.editToggle().click();

      await expect(locators.docs.modeSwitchActive()).toHaveText('Rich Text');
      await expect(prosemirror).toContainText(docsText);
    });

    await test.step('Markdown mode shows the same text', async () => {
      const markdown = await getMarkdownSource(locators);

      expect(markdown).toContain(docsText);
    });
  });
});
