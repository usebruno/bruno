import { closeElectronApp, ElectronApplication, Page, test } from '../../../playwright';
import { expectParseError, expectResponse, launchWithCollection } from './helpers';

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

  test('reads both headers when Transfer-Encoding comes first', async () => {
    await expectResponse(page, 'transfer-encoding-first', { status: 200, showsWarning: true });
  });

  test('reads both headers when Content-Length comes first', async () => {
    await expectResponse(page, 'content-length-first', { status: 200, showsWarning: true });
  });

  test('reads both headers sent with lowercase names', async () => {
    await expectResponse(page, 'lowercase-names', { status: 200, showsWarning: true });
  });

  test('reads a 500 response with both headers', async () => {
    await expectResponse(page, 'server-error', { status: 500, showsWarning: true });
  });

  test('follows a redirect with both headers', async () => {
    await expectResponse(page, 'redirect', { status: 200, showsWarning: true });
  });

  test('reads both headers after a 100 Continue', async () => {
    await expectResponse(page, 'continue-first', { status: 200, showsWarning: true });
  });

  test('reads Transfer-Encoding identity with Content-Length', async () => {
    await expectResponse(page, 'identity-encoding', { status: 200, showsWarning: true });
  });

  test('still rejects bare line endings', async () => {
    await expectParseError(page, 'bare-line-endings');
  });

  test('reads a response with only Content-Length', async () => {
    await expectResponse(page, 'content-length-only', { status: 200, showsWarning: false });
  });

  test('reads a response with only Transfer-Encoding', async () => {
    await expectResponse(page, 'transfer-encoding-only', { status: 200, showsWarning: false });
  });
});
