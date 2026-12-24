import { test, expect, waitForReadyPage } from '../../../playwright';
import { dragTableColumnDivider, openRequest } from '../../../pages';
import { buildMultipartFormLocators } from '../../../pages/request/multipart-form';

test('multipart text expands over the next row and retains edits on blur', async ({ restartApp }) => {
  const page = await waitForReadyPage(await restartApp());
  const form = buildMultipartFormLocators(page);
  await openRequest(page, 'collection', 'chip-tooltip');
  const { cell } = form.textValue(-1);
  await cell.click();
  const payments = Array.from({ length: 12 }, (_, id) => ({ id, amount: 125, currency: 'TRY' }));
  const value = JSON.stringify({ payments }, null, 2);
  await page.keyboard.insertText(value);
  await form.contentTypeHeader.click();
  const { cell: filled, editor, preview, lastLine } = form.textValue(1);
  await expect(preview).toHaveText(value);
  const next = await cell.boundingBox();
  await filled.click();
  await expect.poll(async () => (await editor.boundingBox())!.height).toBeGreaterThan(200);
  expect((await cell.boundingBox())!.y).toBe(next!.y);
  const bottomGap = async () => {
    const bounds = await editor.boundingBox();
    const line = await lastLine.boundingBox();
    return bounds!.y + bounds!.height - line!.y - line!.height;
  };
  await test.step('Scroll to the last line', async () => {
    await editor.click();
    await page.mouse.wheel(0, 4000);
    await expect(lastLine).toHaveText('}');
    await expect.poll(bottomGap).toBeGreaterThanOrEqual(4);
  });
  await page.keyboard.press('ControlOrMeta+Home');
  await page.keyboard.press('ControlOrMeta+End');
  await expect.poll(bottomGap).toBeGreaterThanOrEqual(0);
  await page.keyboard.type(' edited');
  await form.contentTypeHeader.click();
  await expect(preview).toHaveText(value + ' edited');
  await expect(preview).toBeVisible();
  expect((await cell.boundingBox())!.y).toBe(next!.y);

  // A wider column removes the horizontal scrollbar, changing the available height.
  await test.step('Reopen after widening the column', async () => {
    await page.setViewportSize({ width: 1920, height: 858 });
    await filled.click();
    await page.keyboard.press('ControlOrMeta+End');
    await expect(lastLine).toHaveText('} edited');
    await expect.poll(bottomGap).toBeGreaterThanOrEqual(0);
    await editor.hover();
    await page.mouse.wheel(0, 4000);
    await expect.poll(bottomGap).toBeGreaterThanOrEqual(4);
    await form.contentTypeHeader.click();
  });
});

test('scrolls a saved multipart value horizontally on first focus without typing', async ({ restartApp }) => {
  const page = await waitForReadyPage(await restartApp());
  const form = buildMultipartFormLocators(page);
  await page.setViewportSize({ width: 2400, height: 768 });
  await openRequest(page, 'collection', 'long-value');
  const { cell, horizontalBar: bar, scroller, preview } = form.textValue('metadata');
  await expect(cell).toBeVisible();
  await dragTableColumnDivider(page, form.valueResizeHandle, 124 - (await cell.boundingBox())!.width);
  await cell.click();
  await expect(bar).toBeVisible();
  const box = (await bar.boundingBox())!;
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width * 0.2, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.8, y, { steps: 10 });
  await page.mouse.up();
  await expect.poll(() => scroller.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
  await expect(preview).toBeHidden();

  await form.contentTypeHeader.click();
  await test.step('Keep the beginning of a long single line visible after blur', async () => {
    const text = form.textValue('region');
    await text.cell.click();
    // A long single line should show its beginning after editing the end.
    const singleLine = 'start-' + 'x'.repeat(500) + '-end';
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.insertText(singleLine);
    await expect(text.preview).toHaveCount(0);
    await expect.poll(() => text.scroller.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
    await form.contentTypeHeader.click();
    await expect.poll(() => text.scroller.evaluate((el) => el.scrollLeft)).toBe(0);
    await expect(text.lastLine).toHaveText(singleLine);
    await text.cell.hover();
    await page.mouse.wheel(250, 0);
    await form.contentTypeHeader.hover();
    expect(await text.scroller.evaluate((el) => el.scrollLeft)).toBe(0);
  });
});

test('keeps the preview in the cell after leaving the bottom of an upward-opening editor', async ({ restartApp }) => {
  const page = await waitForReadyPage(await restartApp());
  const form = buildMultipartFormLocators(page);
  await page.setViewportSize({ width: 1920, height: 768 });
  await openRequest(page, 'collection', 'long-value');
  const { cell, preview, editor, scroller, lastLine } = form.textValue('summary');
  await expect(preview).toBeVisible();
  const value = await preview.textContent();
  await cell.hover();
  await page.mouse.wheel(0, 280);
  await expect(preview).toBeInViewport({ ratio: 0.95 });
  await cell.click();
  await expect.poll(async () => (await editor.boundingBox())!.y).toBeLessThan((await cell.boundingBox())!.y);
  expect(await scroller.evaluate((el) => el.scrollTop)).toBe(0);
  await page.keyboard.press('ControlOrMeta+End');
  await expect(lastLine).toHaveText('}');
  await lastLine.click();
  // Blur with the caret still on the last line.
  await form.contentTypeHeader.click();
  await expect(preview).toHaveText(value!);
  await expect(preview).toBeInViewport({ ratio: 0.95 });
});

test('drags the vertical scrollbar without using the wheel on first open and reopen', async ({ restartApp }) => {
  const page = await waitForReadyPage(await restartApp());
  const form = buildMultipartFormLocators(page);
  await page.setViewportSize({ width: 1440, height: 768 });
  await openRequest(page, 'collection', 'long-value');
  const { cell, verticalBar: bar, scroller, preview, lastLine } = form.textValue('metadata');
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
      await lastLine.click();
    }
    await form.contentTypeHeader.click();
    await expect(preview).toBeInViewport();
  }
});
