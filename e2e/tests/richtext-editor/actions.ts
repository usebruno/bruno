import { expect, Page } from '../../playwright';
import {
  createCollection,
  createFolder,
  openCollectionSettings,
  openFolderSettings,
  selectCollectionPaneTab,
  selectfolderPaneTab,
  selectRequestPaneTab,
  buildCommonLocators
} from '../../pages';

export const setupRequestDocs = async (page: Page, createTmpDir: (tag?: string) => Promise<string>, collectionName: string) => {
  const tmpDir = await createTmpDir(collectionName);
  const locators = buildCommonLocators(page);
  await createCollection(page, collectionName, tmpDir);
  await locators.sidebar.collection(collectionName).hover();
  await locators.actions.collectionActions(collectionName).click();
  await locators.dropdown.item('New Request').click();
  await page.getByTestId('request-name').fill('test-req');
  await locators.modal.button('Create').click();
  await locators.modal.backdrop().waitFor({ state: 'hidden' });
  await expect(locators.tabs.requestTab('test-req')).toBeVisible();

  await page.waitForSelector('.request-pane');

  await selectRequestPaneTab(page, 'Docs');
  const editBtn = locators.docs.editToggle();
  await editBtn.waitFor({ state: 'visible', timeout: 5000 });
  // The docs toolbar only renders while in edit mode, so its visibility is a
  // more robust "are we editing?" signal than the toggle button's label text.
  const isEditing = await page.locator('.docs-tab-strip').isVisible();
  if (!isEditing) {
    await editBtn.click();
  }

  return locators;
};

export const setupCollectionDocs = async (page: Page, createTmpDir: (tag?: string) => Promise<string>, collectionName: string) => {
  const tmpDir = await createTmpDir(collectionName);
  const locators = buildCommonLocators(page);
  await createCollection(page, collectionName, tmpDir);
  await openCollectionSettings(page, collectionName);
  await selectCollectionPaneTab(page, 'overview');

  const editBtn = locators.docs.collectionDocsEditToggle();
  await editBtn.waitFor({ state: 'visible', timeout: 5000 });
  const isEditing = await page.locator('.docs-tab-strip').isVisible();
  if (!isEditing) {
    await editBtn.click();
  }

  return locators;
};

export const setupFolderDocs = async (page: Page, createTmpDir: (tag?: string) => Promise<string>, collectionName: string, folderName = 'test-folder') => {
  const tmpDir = await createTmpDir(collectionName);
  const locators = buildCommonLocators(page);
  await createCollection(page, collectionName, tmpDir);
  await createFolder(page, folderName, collectionName);
  await openFolderSettings(page, collectionName, folderName);
  await selectfolderPaneTab(page, 'docs');

  const editBtn = locators.docs.folderDocsEditToggle();
  await editBtn.waitFor({ state: 'visible', timeout: 5000 });
  const isEditing = await page.locator('.docs-tab-strip').isVisible();
  if (!isEditing) {
    await editBtn.click();
  }

  return locators;
};

type DocsLocators = ReturnType<typeof buildCommonLocators>;

// Sets the Markdown-mode CodeMirror value directly instead of typing, so a
// multi-line markdown fixture (headings, lists, tables, ...) lands verbatim
// without CodeMirror's list/indent auto-formatting rewriting it as it's typed.
export const setMarkdownSource = async (locators: DocsLocators, markdown: string) => {
  await locators.docs.modeSwitchMarkdown().click();
  const codeEditor = locators.docs.codeEditor();
  await expect(codeEditor).toBeVisible();
  await codeEditor.evaluate((el, value) => {
    (el.closest('.CodeMirror') as any).CodeMirror.setValue(value);
  }, markdown);
};

export const getMarkdownSource = async (locators: DocsLocators): Promise<string> => {
  await locators.docs.modeSwitchMarkdown().click();
  const codeEditor = locators.docs.codeEditor();
  await expect(codeEditor).toBeVisible();
  return codeEditor.evaluate((el) => (el.closest('.CodeMirror') as any).CodeMirror.getValue());
};

// Dispatches a synthetic clipboard paste event (plain text) to the Rich Text editor since Playwright has no OS clipboard.
export const pasteIntoRichTextEditor = async (locators: DocsLocators, text: string) => {
  const prosemirror = locators.docs.proseMirror();
  await expect(prosemirror).toBeVisible();
  await prosemirror.click();
  await prosemirror.evaluate((el, pastedText) => {
    const dataTransfer = new DataTransfer();
    dataTransfer.setData('text/plain', pastedText);
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dataTransfer, bubbles: true, cancelable: true }));
  }, text);
};

export const editorSelectedText = (page: Page) =>
  buildCommonLocators(page).docs.proseMirror().evaluate((el: any) => {
    const { from, to } = el.editor.state.selection;
    return el.editor.state.doc.textBetween(from, to);
  });

// Arrow keys, End and clicks move the browser's caret at once, but ProseMirror only adopts it on the
// `selectionchange` event that follows. Its own keys (Enter, Backspace, Tab) and toolbar commands act
// on ProseMirror's selection, so wait for the two to match before using them after moving the caret.
export const waitForEditorSelection = (page: Page) =>
  expect
    .poll(() =>
      buildCommonLocators(page).docs.proseMirror().evaluate((el: any) => {
        const { view } = el.editor;
        const dom = document.getSelection();
        if (!dom?.anchorNode || !dom.focusNode) return false;
        const { anchor, head } = view.state.selection;
        return view.posAtDOM(dom.anchorNode, dom.anchorOffset) === anchor && view.posAtDOM(dom.focusNode, dom.focusOffset) === head;
      })
    )
    .toBe(true);

export const selectWordInLine = async (page: Page, lineText: string, word: string) => {
  const offset = lineText.indexOf(word);
  expect(offset, `selectWordInLine: "${word}" not found in "${lineText}"`).toBeGreaterThanOrEqual(0);
  const lineStartKey = process.platform === 'darwin' ? 'Meta+ArrowLeft' : 'Home';

  await expect(async () => {
    if ((await editorSelectedText(page)) !== word) {
      await page.keyboard.press(lineStartKey);
      for (let i = 0; i < offset; i++) {
        await page.keyboard.press('ArrowRight');
      }
      for (let i = 0; i < word.length; i++) {
        await page.keyboard.press('Shift+ArrowRight');
      }
    }
    expect(await editorSelectedText(page)).toBe(word);
  }).toPass({ timeout: 10000 });
};

export const clickDocsToolbarBtn = async (locators: DocsLocators, label: string) => {
  const btn = locators.docs.toolbarBtn(label);
  const overflowMenuTrigger = locators.docs.overflowMenuTrigger();
  const dropdownItem = locators.dropdown.item(label);

  await expect(async () => {
    if (await btn.isVisible()) {
      await btn.click({ timeout: 2000 });
      return;
    }

    if (await overflowMenuTrigger.isVisible()) {
      await overflowMenuTrigger.click({ timeout: 2000 });
      await dropdownItem.waitFor({ state: 'visible', timeout: 2000 });
      await dropdownItem.click({ force: true, timeout: 2000 });
      return;
    }

    throw new Error(`Toolbar button "${label}" not found in visible toolbar or overflow dropdown`);
  }).toPass({ timeout: 15000 });
};

export const expectDocsToolbarBtnDisabled = async (locators: DocsLocators, label: string) => {
  const btn = locators.docs.toolbarBtn(label);
  const overflowMenuTrigger = locators.docs.overflowMenuTrigger();
  const dropdownItem = locators.dropdown.item(label);

  await expect(async () => {
    if (await btn.isVisible()) {
      await expect(btn).toBeDisabled({ timeout: 2000 });
      return;
    }

    if (await overflowMenuTrigger.isVisible()) {
      await overflowMenuTrigger.click({ timeout: 2000 });
      await dropdownItem.waitFor({ state: 'visible', timeout: 2000 });
      await expect(dropdownItem).toBeDisabled({ timeout: 2000 });
      // close the dropdown by clicking outside or escape so it doesn't affect subsequent tests
      await locators.docs.proseMirror().click({ force: true });
      return;
    }

    throw new Error(`Toolbar button "${label}" not found in visible toolbar or overflow dropdown`);
  }).toPass({ timeout: 15000 });
};
