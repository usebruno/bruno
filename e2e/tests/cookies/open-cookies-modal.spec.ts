import { test, expect } from '../../playwright';
import { buildCookiesLocators, openCookiesModal, closeCookiesModal } from '../../pages/app-shell/cookies';

test.describe('Cookies Modal', () => {
  test('TC-424: should open the Cookies modal with its header and Add Cookie button, then close it', { tag: '@sanity' }, async ({ page }) => {
    const cookies = buildCookiesLocators(page);

    await openCookiesModal(page);

      await test.step('Verify the modal shows the Cookies title and the empty state Add Cookie button', async () => {
      await expect(cookies.title()).toHaveText('Cookies');
      await expect(cookies.emptyState()).toBeVisible();
      await expect(cookies.emptyStateAddButton()).toBeVisible();
    });
      await expect(cookies.title()).toHaveText('Cookies');
      await expect(cookies.addCookieButton()).toBeVisible();
    });

    await closeCookiesModal(page);

    await test.step('Verify the Cookies modal is closed', async () => {
      await expect(cookies.modal()).toBeHidden();
    });
  });
});
