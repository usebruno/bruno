import { test, expect } from '../../playwright';
import { buildCommonLocators } from '../../pages';
import { buildCookiesLocators, addCookie, CookieInput } from '../../pages/app-shell/cookies';

const COOKIE: CookieInput = {
  domain: 'add-cookie.example.com',
  key: 'session_id',
  value: 'abc123xyz'
};

test.describe('Cookies Modal', () => {
  test('TC-426: add a new cookie with all the mandatory fields filled and list it in the Cookies modal', { tag: '@sanity' }, async ({ newPage: page }) => {
    const cookies = buildCookiesLocators(page);
    const { toast } = buildCommonLocators(page);

    await test.step('Open the Cookies modal from the status bar', async () => {
      await cookies.statusBarTrigger().click();
    });

    await addCookie(page, COOKIE);

    await test.step('Verify the success toast and that the added cookie is listed in the Cookies modal', async () => {
      await expect(toast.byMessage('Cookie added successfully')).toBeVisible();
      await expect(cookies.domain(COOKIE.domain)).toBeVisible();
      await expect(cookies.cookieRow(COOKIE.domain, COOKIE.key)).toBeVisible();
      await expect(cookies.cookieValue(COOKIE.domain, COOKIE.key)).toHaveText(COOKIE.value);
    });
  });
});
