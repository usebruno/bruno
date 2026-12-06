import { test, expect, closeElectronApp } from '../../playwright';
import { buildCommonLocators } from '../../pages';
import { waitForReadyPage } from '../../utils';
import { buildCookiesLocators, openCookiesModal, openAddCookieModal, addCookie, CookieInput } from '../../pages/app-shell/cookies';

const COOKIE: CookieInput = {
  domain: 'add-cookie.example.com',
  key: 'session_id',
  value: 'abc123xyz'
};

test.describe('Cookies Modal', () => {
  test('TC-426: add a new cookie with all the mandatory fields filled and list it in the Cookies modal', { tag: '@sanity' }, async ({ createTmpDir, launchElectronApp }) => {
    const userDataPath = await createTmpDir('add-cookie');
    const app = await launchElectronApp({ userDataPath });
    const page = await waitForReadyPage(app);
    const cookies = buildCookiesLocators(page);
    const { toast } = buildCommonLocators(page);

    await openCookiesModal(page);
    await openAddCookieModal(page);

    await addCookie(page, COOKIE);

    await test.step('Verify the success toast and that the added cookie is listed in the Cookies modal', async () => {
      await expect(toast.byMessage('Cookie added successfully')).toBeVisible();
      await expect(cookies.domain(COOKIE.domain)).toBeVisible();
      await expect(cookies.cookieRow(COOKIE.domain, COOKIE.key)).toBeVisible();
      await expect(cookies.cookieCell.value(COOKIE.domain, COOKIE.key)).toHaveText(COOKIE.value);
    });

    await closeElectronApp(app);
  });
});
