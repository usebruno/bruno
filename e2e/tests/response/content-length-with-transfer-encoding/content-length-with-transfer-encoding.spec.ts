import { closeElectronApp, ElectronApplication, Page, test } from '../../../playwright';
import { expectResponse, launchWithCollection } from './helpers';

test.describe.serial('Responses with both Content-Length and Transfer-Encoding', () => {
  let app: ElectronApplication;
  let page: Page;

  test.beforeAll(async ({ launchElectronApp, createTmpDir }) => {
    ({ app, page } = await launchWithCollection({ launchElectronApp, createTmpDir }));
  });

  test.afterAll(async () => {
    if (app) {
      await closeElectronApp(app);
    }
  });

  test('reads a response with both headers and shows the warning', async () => {
    await expectResponse(page, 'transfer-encoding-first', { status: 200, showsWarning: true });
  });

  test('reads a 500 response with both headers', async () => {
    await expectResponse(page, 'server-error', { status: 500, showsWarning: true });
  });

  test('follows a redirect with both headers', async () => {
    await expectResponse(page, 'redirect', { status: 200, showsWarning: true });
  });

  test('shows no warning for a response with only Content-Length', async () => {
    await expectResponse(page, 'content-length-only', { status: 200, showsWarning: false });
  });
});
