import * as fs from 'fs';
import * as path from 'path';
import yaml from 'js-yaml';
import { test, expect } from '../../../playwright';
import {
  closeAllCollections,
  createCollection,
  createRequest,
  selectRequestPaneTab
} from '../../../pages';
import {
  fillRequestHeaderName,
  readRequestHeaderValueLine,
  requestHeaderValueEditor
} from '../../../pages/request/headers';

/**
 * A trailing space typed into a header value used to render as nothing: the
 * single-line CodeMirror line in EditableTable was styled `white-space: nowrap`,
 * which still collapses whitespace, so the space was neither painted nor did the
 * caret advance until the next character arrived. The line now uses `white-space: pre`.
 */

const collectionName = 'trailing-space-visible';
const requestName = 'request-1';
const OVERFLOW_VALUE = 'value-that-is-far-wider-than-the-value-column-'.repeat(4);

type SavedRequest = { http?: { headers?: { name?: string; value?: string }[] } };

/** Read a header value straight from the request file the app wrote to disk. */
const readSavedHeaderValue = async (requestPath: string, headerName: string): Promise<string | undefined> => {
  try {
    const saved = yaml.load(await fs.promises.readFile(requestPath, 'utf8')) as SavedRequest;
    return saved?.http?.headers?.find((header) => header.name === headerName)?.value;
  } catch {
    // The app rewrites the file on save, so a read racing that write can see a partial file.
    return undefined;
  }
};

test.afterEach(async ({ page }) => {
  await closeAllCollections(page);
});

test('A trailing space in a header value is painted as soon as it is typed', async ({ page, createTmpDir }) => {
  // createCollection treats its location as the parent dir and creates <location>/<name>.
  const collectionLocation = await createTmpDir(collectionName);
  const requestPath = path.join(collectionLocation, collectionName, `${requestName}.yml`);

  await createCollection(page, collectionName, collectionLocation);
  await createRequest(page, requestName, collectionName, { url: 'https://example.com/api' });
  await selectRequestPaneTab(page, 'Headers');

  const rows = page.getByTestId('request-headers-table').locator('tbody tr');
  const valueRow = rows.first();

  await fillRequestHeaderName(page, valueRow, 'X-Bruno-Test');
  await requestHeaderValueEditor(valueRow).click();
  await page.keyboard.type('abc');

  const beforeSpace = await readRequestHeaderValueLine(valueRow);

  await test.step('The line preserves whitespace instead of collapsing it', async () => {
    expect(beforeSpace.whiteSpace).toBe('pre');
  });

  await test.step('Typing a space extends the painted line and advances the caret', async () => {
    await page.keyboard.type(' ');
    const afterSpace = await readRequestHeaderValueLine(valueRow);

    expect(afterSpace.value).toBe('abc ');
    expect(afterSpace.paintedText).toBe('abc ');
    // A collapsed space keeps the same width and caret position; a painted one advances both.
    expect(afterSpace.textWidth).toBeGreaterThan(beforeSpace.textWidth);
    expect(afterSpace.cursorX).toBeGreaterThan(beforeSpace.cursorX);
  });

  await test.step('The next character does not "reveal" the already typed space', async () => {
    await page.keyboard.type('d');
    const afterLetter = await readRequestHeaderValueLine(valueRow);
    expect(afterLetter.value).toBe('abc d');
    expect(afterLetter.paintedText).toBe('abc d');
  });

  await test.step('A value wider than the column stays on one row and is clipped', async () => {
    const overflowRow = rows.nth(1);
    await fillRequestHeaderName(page, overflowRow, 'X-Bruno-Long');
    await requestHeaderValueEditor(overflowRow).click();
    await page.keyboard.type(OVERFLOW_VALUE);

    const layout = await requestHeaderValueEditor(overflowRow).evaluate((el: any) => {
      const painted = el.querySelector('.CodeMirror-line');
      const cell = el.closest('td');
      const range = document.createRange();
      range.selectNodeContents(painted);
      return {
        // Width of the painted glyphs vs. the space the cell gives them.
        textWidth: range.getBoundingClientRect().width,
        cellWidth: cell.clientWidth,
        editorWidth: el.clientWidth,
        lines: el.querySelectorAll('.CodeMirror-line').length,
        lineHeight: painted.getBoundingClientRect().height,
        rowHeight: cell.getBoundingClientRect().height,
        whiteSpace: getComputedStyle(painted).whiteSpace
      };
    });

    // The value genuinely overflows, so the clipping assertions below mean something.
    expect(layout.textWidth).toBeGreaterThan(layout.cellWidth);
    expect(layout.textWidth).toBeGreaterThan(layout.editorWidth);
    // `pre` must not wrap it onto a second line, and the row keeps its single-row height.
    expect(layout.whiteSpace).toBe('pre');
    expect(layout.lines).toBe(1);
    expect(layout.lineHeight).toBeLessThan(40);
    expect(layout.rowHeight).toBeLessThan(40);

    // Nothing spills outside the cell: the value is clipped, not painted over its neighbours.
    const cellOverflow = await rows
      .nth(1)
      .locator('td')
      .nth(2)
      .evaluate((cell: HTMLElement) => ({
        scrollWidth: cell.scrollWidth,
        clientWidth: cell.clientWidth,
        overflow: getComputedStyle(cell).overflow
      }));
    expect(cellOverflow.overflow).toBe('hidden');
    expect(cellOverflow.scrollWidth).toBeLessThanOrEqual(cellOverflow.clientWidth + 1);
  });

  await test.step('The trailing space survives save and re-render', async () => {
    await requestHeaderValueEditor(valueRow).click();
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowRight' : 'Control+End');
    await page.keyboard.type(' ');
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+s' : 'Control+s');
    await expect(page.getByText('Request saved successfully').last()).toBeVisible();

    // Read the file the app wrote, not the live editor buffer.
    await expect.poll(() => readSavedHeaderValue(requestPath, 'X-Bruno-Test')).toBe('abc d ');

    // The space is still painted after the save re-render.
    const afterSave = await readRequestHeaderValueLine(valueRow);
    expect(afterSave.value).toBe('abc d ');
    expect(afterSave.paintedText).toBe('abc d ');
  });
});
