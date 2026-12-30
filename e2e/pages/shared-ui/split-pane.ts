import { test, Locator } from '../../playwright';

export const getPaneWidths = (dragbar: Locator) =>
  dragbar.evaluate((el) => ({
    left: Math.round(el.previousElementSibling!.getBoundingClientRect().width),
    right: Math.round(el.nextElementSibling!.getBoundingClientRect().width)
  }));

export const dragDivider = async (dragbar: Locator, deltaX: number) => {
  await test.step(`Drag the divider by ${deltaX}px`, async () => {
    const page = dragbar.page();
    await dragbar.waitFor({ state: 'visible' });
    const box = await dragbar.boundingBox();
    if (!box) throw new Error('Divider has no bounding box');
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;

    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + deltaX, y, { steps: 10 });
    await page.mouse.up();
  });
};
