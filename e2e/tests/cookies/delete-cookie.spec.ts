import { test, expect } from '../../playwright';
import { buildCommonLocators } from '../../pages';
import { buildCookiesLocators, addCookie, CookieInput } from '../../pages/app-shell/cookies';

const COOKIE: CookieInput = {
  domain: 'delete-cookie.example.com',
  key: 'session_id',
  value: 'to-be-deleted'
};

test.describe('Cookies Modal', () => {
  test('TC-431: delete an existing cookie from the row delete icon', { tag: '@sanity' }, async ({ newPage: page }) => {
    const cookies = buildCookiesLocators(page);
    const { toast } = buildCommonLocators(page);

    await test.step('Open the Cookies modal from the status bar', async () => {
      await cookies.statusBarTrigger().click();
    });

    await addCookie(page, COOKIE);

    await test.step('Click the delete icon on the cookie row', async () => {
      await cookies.deleteCookieButton(COOKIE.domain, COOKIE.key).click();
    });

    await test.step('Verify the Delete Cookie modal asks to confirm deleting the selected cookie', async () => {
      await expect(cookies.deleteCookieDialog.title()).toHaveText('Delete Cookie');
      await expect(cookies.deleteCookieDialog.modal()).toContainText(`Are you sure you want to delete the cookie ${COOKIE.key}?`);
    });

    await test.step('Confirm the deletion', async () => {
      await cookies.deleteCookieDialog.deleteButton().click();
    });

    await test.step('Verify the success toast and that the cookie is removed', async () => {
      await expect(toast.byMessage('Cookie deleted successfully')).toBeVisible();
      await expect(cookies.emptyState()).toBeVisible();
    });
  });
});
