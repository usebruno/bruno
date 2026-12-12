import { test, expect } from '../../playwright';
import { buildCommonLocators, closeAllCollections, createCollection, createRequest, openRequest } from '../../pages';

const COLLECTION_NAME = 'TabStripWheelCol';
const REQUEST_COUNT = 10;
const reqName = (index: number) => `req-${String(index).padStart(3, '0')}`;

test.describe('Request tab strip mouse-wheel scroll', () => {
  test.setTimeout(120000);

  test.afterEach(async ({ page }) => {
    await closeAllCollections(page);
  });

  test('vertical mouse wheel scrolls an overflowing tab strip horizontally', async ({ page, createTmpDir }) => {
    const locators = buildCommonLocators(page);
    const strip = locators.tabs.scrollContainer();
    const stripScrollLeft = () => strip.evaluate((element) => element.scrollLeft);

    await test.step('Open enough requests for the tab strip to overflow', async () => {
      await createCollection(page, COLLECTION_NAME, await createTmpDir('tab-strip-wheel'));
      for (let index = 1; index <= REQUEST_COUNT; index += 1) {
        await createRequest(page, reqName(index), COLLECTION_NAME);
      }
      for (let index = 1; index <= REQUEST_COUNT; index += 1) {
        await openRequest(page, COLLECTION_NAME, reqName(index), { persist: true });
      }

      await expect(locators.tabs.leftChevron()).toBeVisible();
      await expect.poll(stripScrollLeft).toBeGreaterThan(0);
    });

    await test.step('Wheel up over the strip scrolls it back towards the first tab', async () => {
      const before = await stripScrollLeft();
      await strip.hover();
      await page.mouse.wheel(0, -200);

      await expect.poll(stripScrollLeft).toBeLessThan(before);
    });

    await test.step('Wheel down over the strip scrolls it forward again', async () => {
      const before = await stripScrollLeft();
      await strip.hover();
      await page.mouse.wheel(0, 200);

      await expect.poll(stripScrollLeft).toBeGreaterThan(before);
    });
  });
});
