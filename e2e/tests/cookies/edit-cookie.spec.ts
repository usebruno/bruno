import { test, expect, closeElectronApp } from '../../playwright';
import { buildCommonLocators } from '../../pages';
import { waitForReadyPage } from '../../utils';
import {
  buildCookiesLocators,
  openCookiesModal,
  openAddCookieModal,
  addCookie,
  openEditCookieModal,
  updateCookieValue,
  CookieInput
} from '../../pages/app-shell/cookies';

const COOKIE: CookieInput = {
  domain: 'edit-cookie.example.com',
  key: 'session_id',
  value: 'original-value'
};
const UPDATED_VALUE = 'updated-value';

test.describe('Cookies Modal', () => {
  test('TC-430: edit an existing cookie value from the row edit icon', { tag: '@sanity' }, async ({ createTmpDir, launchElectronApp }) => {
    const userDataPath = await createTmpDir('edit-cookie');
    const app = await launchElectronApp({ userDataPath });
    const page = await waitForReadyPage(app);
    const cookies = buildCookiesLocators(page);
    const { toast } = buildCommonLocators(page);

    await openCookiesModal(page);
    await openAddCookieModal(page);
    await addCookie(page, COOKIE);

    await openEditCookieModal(page, COOKIE.domain, COOKIE.key);

    await updateCookieValue(page, UPDATED_VALUE);

    await test.step('Verify the success toast and the updated cookie', async () => {
      await expect(toast.byMessage('Cookie modified successfully')).toBeVisible();
      await expect(cookies.cookieCell.value(COOKIE.domain, COOKIE.key)).toHaveText(UPDATED_VALUE);
    });

    await closeElectronApp(app);
  });
});
