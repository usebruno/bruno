import { test, expect } from '../../playwright';
import { buildCommonLocators, closeAllCollections, closeAllOpenTabs, openRequest, selectRequestPaneTab } from '../../pages';
import { clickDocsToolbarBtn, getMarkdownSource } from './actions';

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

  test.afterAll(async ({ pageWithUserData: page }) => {
    await closeAllCollections(page);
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

    await prosemirror.click();
    await page.keyboard.type('bold italic strike');

    await test.step('Select "bold" and click Bold', async () => {
      await page.keyboard.press('Home');
      for (let i = 0; i < 'bold'.length; i++) {
        await page.keyboard.press('Shift+ArrowRight');
      }
      await clickDocsToolbarBtn(locators, 'Bold');

      await expect(prosemirror.locator('strong')).toHaveText('bold');
      await expect(locators.docs.toolbarBtn('Bold')).toHaveClass(/is-active/);
    });

    await test.step('Select "italic" and click Italic', async () => {
      // Collapse the selection to its end, then step over the space.
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('ArrowRight');
      for (let i = 0; i < 'italic'.length; i++) {
        await page.keyboard.press('Shift+ArrowRight');
      }
      await clickDocsToolbarBtn(locators, 'Italic');

      await expect(prosemirror.locator('em')).toHaveText('italic');
    });

    await test.step('Select "strike" and click Strikethrough', async () => {
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('ArrowRight');
      for (let i = 0; i < 'strike'.length; i++) {
        await page.keyboard.press('Shift+ArrowRight');
      }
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
