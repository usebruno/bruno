import { test, expect } from '../../playwright';
import { buildCookiesLocators } from '../../pages/app-shell/cookies';

test.describe('Cookies Modal', () => {
  test('TC-424: should open the Cookies modal with its header and Add Cookie button, then close it', { tag: '@sanity' }, async ({ newPage: page }) => {
    const cookies = buildCookiesLocators(page);

    await test.step('Open the Cookies modal from the status bar', async () => {
      await cookies.statusBarTrigger().click();
    });

    await test.step('Verify the modal shows the Cookies title and the empty state Add Cookie button', async () => {
      await expect(cookies.title()).toHaveText('Cookies');
      await expect(cookies.emptyState()).toBeVisible();
      await expect(cookies.emptyStateAddButton()).toBeVisible();
    });

    await test.step('Close the Cookies modal', async () => {
      await cookies.closeButton().click();
    });

    await test.step('Verify the Cookies modal is closed', async () => {
      await expect(cookies.modal()).toBeHidden();
    });
  });
});
