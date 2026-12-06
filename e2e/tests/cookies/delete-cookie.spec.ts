import { test, expect, closeElectronApp } from '../../playwright';
import { buildCommonLocators } from '../../pages';
import { waitForReadyPage } from '../../utils';
import {
  buildCookiesLocators,
  openCookiesModal,
  openAddCookieModal,
  addCookie,
  openDeleteCookieModal,
  confirmDeleteCookie,
  CookieInput
} from '../../pages/app-shell/cookies';

const COOKIE: CookieInput = {
  domain: 'delete-cookie.example.com',
  key: 'session_id',
  value: 'to-be-deleted'
};

test.describe('Cookies Modal', () => {
  test('TC-431: delete an existing cookie from the row delete icon', { tag: '@sanity' }, async ({ createTmpDir, launchElectronApp }) => {
    const userDataPath = await createTmpDir('delete-cookie');
    const app = await launchElectronApp({ userDataPath });
    const page = await waitForReadyPage(app);
    const cookies = buildCookiesLocators(page);
    const { toast } = buildCommonLocators(page);

    await openCookiesModal(page);
    await openAddCookieModal(page);
    await addCookie(page, COOKIE);

    await openDeleteCookieModal(page, COOKIE.domain, COOKIE.key);

    await test.step('Verify the Delete Cookie modal asks to confirm deleting the selected cookie', async () => {
      await expect(cookies.deleteCookieDialog.title()).toHaveText('Delete Cookie');
      await expect(cookies.deleteCookieDialog.modal()).toContainText(`Are you sure you want to delete the cookie ${COOKIE.key}?`);
    });

    await confirmDeleteCookie(page);

    await test.step('Verify the success toast and that the cookie is removed', async () => {
      await expect(toast.byMessage('Cookie deleted successfully')).toBeVisible();
      await expect(cookies.emptyState()).toBeVisible();
    });

    await closeElectronApp(app);
  });
});
