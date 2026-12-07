import { test, expect, Locator } from '../../../playwright';
import {
  closeAllCollections,
  createCollection,
  createRequest,
  selectRequestPaneTab
} from '../../../pages';
import { fillRequestHeaderName } from '../../../pages/request/headers';

/**
 * A trailing space typed into a header value used to render as nothing: the
 * single-line CodeMirror line in EditableTable was styled `white-space: nowrap`,
 * which still collapses whitespace, so the space was neither painted nor did the
 * caret advance until the next character arrived. The line now uses `white-space: pre`.
 */

const valueEditorOf = (row: Locator) => row.getByTestId('column-value').locator('.CodeMirror');

/** Read what CodeMirror actually paints for the line, plus the caret box. */
const readValueLine = (row: Locator) =>
  valueEditorOf(row).evaluate((el: any) => {
    const cm = el.CodeMirror;
    const line = el.querySelector('.CodeMirror-line');
    const range = document.createRange();
    range.selectNodeContents(line);
    return {
      value: cm.getValue(),
      paintedText: line.textContent,
      textWidth: range.getBoundingClientRect().width,
      cursorX: cm.cursorCoords(true, 'local').left,
      whiteSpace: getComputedStyle(line).whiteSpace,
      overflow: getComputedStyle(line).overflow,
      textOverflow: getComputedStyle(line).textOverflow
    };
  });

test.afterEach(async ({ page }) => {
  await closeAllCollections(page);
});

test('A trailing space in a header value is painted as soon as it is typed', async ({ page, createTmpDir }) => {
  const collectionName = 'trailing-space-visible';

  await createCollection(page, collectionName, await createTmpDir(collectionName));
  await createRequest(page, 'request-1', collectionName, { url: 'https://example.com/api' });
  await selectRequestPaneTab(page, 'Headers');

  const firstRow = page.getByTestId('request-headers-table').locator('tbody tr').first();

  await fillRequestHeaderName(page, firstRow, 'X-Bruno-Test');
  await valueEditorOf(firstRow).click();
  await page.keyboard.type('abc');

  const beforeSpace = await readValueLine(firstRow);

  await test.step('The line preserves whitespace instead of collapsing it', async () => {
    expect(beforeSpace.whiteSpace).toBe('pre');
  });

  await test.step('Typing a space extends the painted line and advances the caret', async () => {
    await page.keyboard.type(' ');
    const afterSpace = await readValueLine(firstRow);

    expect(afterSpace.value).toBe('abc ');
    expect(afterSpace.paintedText).toBe('abc ');
    // A collapsed space keeps the same width and caret position; a painted one advances both.
    expect(afterSpace.textWidth).toBeGreaterThan(beforeSpace.textWidth);
    expect(afterSpace.cursorX).toBeGreaterThan(beforeSpace.cursorX);
  });

  await test.step('The next character does not "reveal" the already typed space', async () => {
    await page.keyboard.type('d');
    const afterLetter = await readValueLine(firstRow);
    expect(afterLetter.value).toBe('abc d');
    expect(afterLetter.paintedText).toBe('abc d');
  });

  await test.step('Long values still clip to one row with an ellipsis', async () => {
    const { overflow, textOverflow } = await readValueLine(firstRow);
    expect(overflow).toBe('hidden');
    expect(textOverflow).toBe('ellipsis');
  });

  await test.step('A trailing space survives save and re-render', async () => {
    await page.keyboard.type(' ');
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+s' : 'Control+s');
    await expect(page.getByText('Request saved successfully').last()).toBeVisible();

    const afterSave = await readValueLine(firstRow);
    expect(afterSave.value).toBe('abc d ');
    expect(afterSave.paintedText).toBe('abc d ');
  });
});
