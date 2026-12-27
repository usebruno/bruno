import { test, expect } from '../../playwright';
import { buildCommonLocators } from '../../pages';
import { buildCookiesLocators, addCookie, editCookieValue, CookieInput } from '../../pages/app-shell/cookies';

const COOKIE: CookieInput = {
  domain: 'edit-cookie.example.com',
  key: 'session_id',
  value: 'original-value'
};
const UPDATED_VALUE = 'updated-value';

test.describe('Cookies Modal', () => {
  test('TC-430: edit an existing cookie value from the row edit icon', { tag: '@sanity' }, async ({ newPage: page }) => {
    const cookies = buildCookiesLocators(page);
    const { toast } = buildCommonLocators(page);

    await test.step('Open the Cookies modal from the status bar', async () => {
      await cookies.statusBarTrigger().click();
    });

    await addCookie(page, COOKIE);

    await editCookieValue(page, COOKIE.domain, COOKIE.key, UPDATED_VALUE);

    await test.step('Verify the success toast and the updated cookie', async () => {
      await expect(toast.byMessage('Cookie modified successfully')).toBeVisible();
      await expect(cookies.cookieValue(COOKIE.domain, COOKIE.key)).toHaveText(UPDATED_VALUE);
    });
  });
});
