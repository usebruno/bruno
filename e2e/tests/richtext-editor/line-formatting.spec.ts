import { test, expect } from '../../playwright';
import { buildCommonLocators, closeAllOpenTabs, openRequest, selectRequestPaneTab } from '../../pages';
import { clickDocsToolbarBtn, getMarkdownSource, selectWordInLine, waitForEditorSelection } from './actions';

test.describe('Rich Text Editor Edge Cases - Line Formatting', () => {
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

  test('Line-Level Formatting', async ({ pageWithUserData: page }) => {
    const locators = buildCommonLocators(page);

    const prosemirror = locators.docs.proseMirror();
    await expect(prosemirror).toBeVisible();

    await prosemirror.click();
    await page.keyboard.type('Line 1');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Line 2');

    await page.keyboard.press('ArrowUp');
    await waitForEditorSelection(page);

    await locators.docs.headingDropdown().click();
    await locators.dropdown.item('Heading 1').click();

    await expect(prosemirror.locator('h1')).toHaveCount(1);
    await expect(prosemirror.locator('h1')).toContainText('Line 1');
    await expect(prosemirror.locator('p')).toContainText('Line 2');
  });

  test('Toolbar Tooltips visibility', async ({ pageWithUserData: page }) => {
    const locators = buildCommonLocators(page);

    const boldButton = locators.docs.toolbarBtn('Bold');
    await expect(boldButton).toBeVisible();

    await boldButton.hover();

    await expect(locators.docs.tooltip('Bold')).toBeVisible();
  });

  test('Text Formatting and Undo/Redo', async ({ pageWithUserData: page }) => {
    const locators = buildCommonLocators(page);

    const prosemirror = locators.docs.proseMirror();
    await expect(prosemirror).toBeVisible();

    await prosemirror.click();
    await page.keyboard.type('Hello World');

    await page.keyboard.down('Shift');
    for (let i = 0; i < 5; i++) {
      await page.keyboard.press('ArrowLeft');
    }
    await page.keyboard.up('Shift');
    await waitForEditorSelection(page);

    await clickDocsToolbarBtn(locators, 'Bold');
    await expect(prosemirror.locator('strong')).toHaveText('World');

    await clickDocsToolbarBtn(locators, 'Italic');
    await expect(prosemirror.locator('strong em, em strong').first()).toHaveText('World');

    await clickDocsToolbarBtn(locators, 'Undo');
    await expect(prosemirror.locator('em')).toHaveCount(0);
    await expect(prosemirror.locator('strong')).toHaveText('World');

    await clickDocsToolbarBtn(locators, 'Redo');
    await expect(prosemirror.locator('strong em, em strong').first()).toHaveText('World');

    await clickDocsToolbarBtn(locators, 'Strikethrough');
    await expect(prosemirror.locator('s')).toHaveText('World');

    await clickDocsToolbarBtn(locators, 'Inline code');
    await expect(prosemirror.locator('code')).toHaveText('World');
  });

  test('TC-6468: Bold, Italic and Strikethrough from the toolbar format the selected words', { tag: '@sanity' }, async ({ pageWithUserData: page }) => {
    const locators = buildCommonLocators(page);
    const prosemirror = locators.docs.proseMirror();

    const lineText = 'bold italic strike';

    await prosemirror.click();
    await expect(prosemirror).toBeFocused();
    await page.keyboard.type(lineText);

    await test.step('Choose Bold toolbar option to make the pre-selected word bold', async () => {
      await selectWordInLine(page, lineText, 'bold');
      await clickDocsToolbarBtn(locators, 'Bold');

      await expect(locators.docs.boldText()).toHaveText('bold');
    });

    await test.step('Choose Italic toolbar option to make the pre-selected word italic', async () => {
      await selectWordInLine(page, lineText, 'italic');
      await clickDocsToolbarBtn(locators, 'Italic');

      await expect(locators.docs.italicText()).toHaveText('italic');
    });

    await test.step('Choose Strikethrough toolbar option to strike through the pre-selected word', async () => {
      await selectWordInLine(page, lineText, 'strike');
      await clickDocsToolbarBtn(locators, 'Strikethrough');

      await expect(locators.docs.strikethroughText()).toHaveText('strike');
    });

    await test.step('Markdown shows the bold, italic and strike markers', async () => {
      const markdown = await getMarkdownSource(locators);

      expect(markdown).toContain('**bold**');
      expect(markdown).toMatch(/(\*italic\*|_italic_)/);
      expect(markdown).toContain('~~strike~~');
    });
  });
});
