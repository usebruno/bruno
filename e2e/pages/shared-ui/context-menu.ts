import { test, type Page, type Locator } from '../../playwright';
import { closeAllCollections } from '../collection/manage';

/**
 * The layout box of an element that is on screen.
 * @param locator - The element to measure
 * @returns The element's bounding box
 */
export const boxOf = async (locator: Locator) => {
  const box = await locator.boundingBox();
  if (!box) {
    throw new Error('element has no bounding box (not visible)');
  }
  return box;
};

// Where the next right-click lands in the viewport. A row can be scrolled before it is clicked, so
// the click position is read from the event the app receives instead of from an earlier measurement.
const nextContextMenuPoint = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<{ x: number; y: number }>((resolve) => {
        document.addEventListener(
          'contextmenu',
          (event) => resolve({ x: event.clientX, y: event.clientY }),
          { capture: true, once: true }
        );
      })
  );

/**
 * Right-clicks a row well inside it, away from the ⋯ button at its right end.
 * @param page - The page object
 * @param row - The row to right-click
 * @param x - Distance from the left edge of the row where the click lands
 * @returns The viewport point the click landed on
 */
export const rightClickRow = async (page: Page, row: Locator, x = 60) =>
  test.step('Right-click and note where the pointer landed', async () => {
    const clickedAt = nextContextMenuPoint(page);
    await row.click({ button: 'right', position: { x, y: (await boxOf(row)).height / 2 } });
    return clickedAt;
  });

/**
 * Close the menu a test left open, since it can cover the ⋯ buttons the collection cleanup clicks,
 * then close all collections.
 * @param page - The page object
 */
export const closeAllCollectionsAndMenus = async (page: Page) => {
  await test.step('Close the open menu and all collections', async () => {
    await page.keyboard.press('Escape');
    await closeAllCollections(page);
  });
};
