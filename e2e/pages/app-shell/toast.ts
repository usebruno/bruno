import { expect, Page } from '../../playwright';

/**
 * Toast (react-hot-toast) locators, parameterised by message.
 */
export const buildToastLocators = (page: Page) => ({
  byMessage: (message: string | RegExp) => page.getByTestId('toaster').getByRole('status').filter({ hasText: message }),
  all: () => page.getByTestId('toaster').getByRole('status')
});

/**
 * Wait until no toast is on screen. Toasts stack at the top centre, over the URL bar and tabs,
 * and stay up while the mouse is on them, so the mouse is moved away first.
 * A closed toast can stay in the DOM above the window, so only on-screen toasts count.
 * @param page - The page object
 */
export const waitForToastsToClear = async (page: Page) => {
  await page.mouse.move(0, 0);
  const onScreen = () => buildToastLocators(page).all()
    .evaluateAll((toasts) => toasts.filter((t) => t.getBoundingClientRect().bottom > 0).length);
  // waitFor cannot check position, so it would also wait for closed toasts still in the DOM
  await expect.poll(onScreen).toBe(0);
};
