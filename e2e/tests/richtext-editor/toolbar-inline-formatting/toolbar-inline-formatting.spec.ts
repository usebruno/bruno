import { test, expect } from '../../../playwright';
import { buildCommonLocators, closeAllCollections, openRequest, selectRequestPaneTab } from '../../../pages';
import { clickDocsToolbarBtn, getMarkdownSource, selectRight } from '../actions';

test.describe('Rich Text Editor - Toolbar Inline Formatting', () => {
  test.afterEach(async ({ pageWithUserData: page }) => {
    await closeAllCollections(page);
  });

  test('TC-6468: Bold, Italic and Strikethrough from the toolbar format the selected words', { tag: '@sanity' }, async ({ pageWithUserData: page }) => {
    const locators = buildCommonLocators(page);
    const prosemirror = locators.docs.proseMirror();

    await openRequest(page, 'richtext-docs', 'docs-req');
    await selectRequestPaneTab(page, 'Docs');
    await locators.docs.editToggle().click();
    await prosemirror.waitFor({ state: 'visible' });

    await prosemirror.click();
    await page.keyboard.type('bold italic strike');

    await test.step('Select "bold" and click Bold', async () => {
      await page.keyboard.press('Home');
      await selectRight(page, 'bold'.length);
      await clickDocsToolbarBtn(locators, 'Bold');

      await expect(prosemirror.locator('strong')).toHaveText('bold');
      await expect(locators.docs.toolbarBtn('Bold')).toHaveClass(/is-active/);
    });

    await test.step('Select "italic" and click Italic', async () => {
      // Collapse the selection to its end, then step over the space.
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('ArrowRight');
      await selectRight(page, 'italic'.length);
      await clickDocsToolbarBtn(locators, 'Italic');

      await expect(prosemirror.locator('em')).toHaveText('italic');
    });

    await test.step('Select "strike" and click Strikethrough', async () => {
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('ArrowRight');
      await selectRight(page, 'strike'.length);
      await clickDocsToolbarBtn(locators, 'Strikethrough');

      await expect(prosemirror.locator('s')).toHaveText('strike');
    });

    await test.step('Markdown shows the bold, italic and strike markers', async () => {
      const markdown = await getMarkdownSource(locators);

      expect(markdown).toContain('**bold**');
      expect(markdown).toMatch(/(\*italic\*|_italic_)/);
      expect(markdown).toContain('~~strike~~');
    });
  });
});
