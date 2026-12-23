import { test, expect } from '../../../playwright';
import { closeAllCollections } from '../../../pages';

test.afterAll(async ({ pageWithUserData: page }) => {
  await closeAllCollections(page);
});

test('multipart text expands over the next row and retains edits on blur', async ({ pageWithUserData: page }) => {
  await page.locator('#sidebar-collection-name').getByText('collection').click();
  await page.locator('.collection-item-name').filter({ hasText: 'chip-tooltip' }).click();
  const cell = page.locator('.multipart-value').last();
  await cell.click();
  const payments = Array.from({ length: 12 }, (_, id) => ({ id, amount: 125, currency: 'TRY' }));
  const value = JSON.stringify({ payments }, null, 2);
  await page.keyboard.insertText(value);
  await page.getByText('Content-Type', { exact: true }).first().click();
  const filled = page.locator('.multipart-value').first();
  await expect(filled.locator('.value-preview')).toHaveText(value);
  const next = await cell.boundingBox();
  await filled.click();
  const editor = filled.locator('.value-editor');
  await expect.poll(async () => (await editor.boundingBox())!.height).toBeGreaterThan(200);
  expect((await cell.boundingBox())!.y).toBe(next!.y);
  await editor.click();
  await page.mouse.wheel(0, 4000);
  const lastLine = editor.locator('.CodeMirror-code .CodeMirror-line').last();
  await expect(lastLine).toHaveText('}');
  const bottomGap = async () => {
    const bounds = await editor.boundingBox();
    const line = await lastLine.boundingBox();
    return bounds!.y + bounds!.height - line!.y - line!.height;
  };
  await expect.poll(bottomGap).toBeGreaterThanOrEqual(4);
  await page.keyboard.press('Control+Home');
  await page.keyboard.press('Control+End');
  await expect.poll(bottomGap).toBeGreaterThanOrEqual(0);
  await page.keyboard.type(' edited');
  await page.getByText('Content-Type', { exact: true }).first().click();
  await expect(filled.locator('.value-preview')).toHaveText(value + ' edited');
  await expect(filled.locator('.value-preview')).toBeVisible();
  await expect(editor).toHaveCSS('position', 'static');

  // A wider column removes the horizontal scrollbar, changing the available height.
  await page.setViewportSize({ width: 1920, height: 858 });
  await filled.click();
  await page.keyboard.press('Control+End');
  await expect(lastLine).toHaveText('} edited');
  await expect.poll(bottomGap).toBeGreaterThanOrEqual(0);
  await editor.hover();
  await page.mouse.wheel(0, 4000);
  await expect.poll(bottomGap).toBeGreaterThanOrEqual(4);
  await page.getByText('Content-Type', { exact: true }).first().click();
});

test('scrolls a saved multipart value horizontally on first focus without typing', async ({ pageWithUserData: page }) => {
  await page.setViewportSize({ width: 2400, height: 768 });
  await page.locator('#sidebar-collection-name').getByText('collection').click();
  await page.locator('.collection-item-name').filter({ hasText: 'long-value' }).click();
  const cell = page.locator('.multipart-value').first();
  await expect(cell).toBeVisible();
  const handle = page.getByTestId('multipart-form-table-resize-handle-value');
  const edge = (await handle.boundingBox())!;
  const center = edge.y + edge.height / 2;
  await page.mouse.move(edge.x + edge.width / 2, center);
  await page.mouse.down();
  await page.mouse.move(edge.x - (await cell.boundingBox())!.width + 124, center, { steps: 8 });
  await page.mouse.up();
  await cell.click();
  const bar = cell.locator('.CodeMirror-hscrollbar');
  const scroller = cell.locator('.CodeMirror-scroll');
  await expect(bar).toBeVisible();
  const box = (await bar.boundingBox())!;
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width * 0.2, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.8, y, { steps: 10 });
  await page.mouse.up();
  await expect.poll(() => scroller.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
  await expect(cell.locator('.value-preview')).toBeHidden();

  await page.getByText('Content-Type', { exact: true }).first().click();
  const textCell = page.locator('.multipart-value').nth(1);
  const textScroller = textCell.locator('.CodeMirror-scroll');
  await textCell.click();
  // A long single line should show its beginning after editing the end.
  const singleLine = 'start-' + 'x'.repeat(500) + '-end';
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.insertText(singleLine);
  await expect(textCell.locator('.value-preview')).toHaveCount(0);
  await expect.poll(() => textScroller.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
  await page.getByText('Content-Type', { exact: true }).first().click();
  await expect.poll(() => textScroller.evaluate((el) => el.scrollLeft)).toBe(0);
  await expect(textCell.locator('.CodeMirror-line')).toHaveText(singleLine);
});

test('keeps the preview in the cell after leaving the bottom of an upward-opening editor', async ({ pageWithUserData: page }) => {
  await page.setViewportSize({ width: 1920, height: 768 });
  await page.locator('#sidebar-collection-name').getByText('collection').click();
  await page.locator('.collection-item-name').filter({ hasText: 'long-value' }).click();
  const cell = page.locator('.multipart-value').nth(6);
  const preview = cell.locator('.value-preview');
  const value = await preview.textContent();
  const scroller = cell.locator('.CodeMirror-scroll');
  await expect(scroller).toHaveCSS('overflow-y', 'hidden');
  await cell.hover();
  await page.mouse.wheel(0, 280);
  await expect(preview).toBeInViewport({ ratio: 0.95 });
  await cell.click();
  const editor = cell.locator('.value-editor');
  await expect.poll(async () => (await editor.boundingBox())!.y).toBeLessThan((await cell.boundingBox())!.y);
  expect(await scroller.evaluate((el) => el.scrollTop)).toBe(0);
  await page.keyboard.press('Control+End');
  const last = editor.locator('.CodeMirror-code .CodeMirror-line').last();
  await expect(last).toHaveText('}');
  await last.click();
  // Blur with the caret still on the last line.
  await page.getByText('Content-Type', { exact: true }).first().click();
  await expect(preview).toHaveText(value!);
  await expect(preview).toBeInViewport({ ratio: 0.95 });
});

test('drags the vertical scrollbar without using the wheel on first open and reopen', async ({ pageWithUserData: page }) => {
  await page.setViewportSize({ width: 1440, height: 768 });
  await page.locator('#sidebar-collection-name').getByText('collection').click();
  await page.locator('.collection-item-name').filter({ hasText: 'long-value' }).click();
  const cell = page.locator('.multipart-value').first();
  const bar = cell.locator('.CodeMirror-vscrollbar');
  const scroller = cell.locator('.CodeMirror-scroll');
  const scrollTop = () => scroller.evaluate((el) => el.scrollTop);

  for (const direction of [1, -1]) {
    await cell.click();
    await expect(bar).toBeVisible();
    const box = (await bar.boundingBox())!;
    const x = box.x + box.width / 2;
    const thumbCenter = await bar.evaluate((el) => (el.scrollTop + el.clientHeight / 2) / el.scrollHeight);
    const y = box.y + box.height * thumbCenter;
    await page.mouse.move(x, y);
    await expect.poll(() => bar.evaluate((el) => el.matches(':hover'))).toBe(true);
    const before = await scrollTop();
    await page.mouse.down();
    await page.mouse.move(x, y + direction * box.height * 0.7, { steps: 12 });
    await page.mouse.up();
    await expect.poll(async () => direction * (await scrollTop() - before)).toBeGreaterThan(0);
    if (direction === 1) {
      await cell.locator('.CodeMirror-code .CodeMirror-line').last().click();
    }
    await page.getByText('Content-Type', { exact: true }).first().click();
    await expect(cell.locator('.value-preview')).toBeInViewport();
  }
});
