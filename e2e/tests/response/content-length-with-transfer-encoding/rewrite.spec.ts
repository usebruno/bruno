import { closeElectronApp, ElectronApplication, Page, test } from '../../../playwright';
import { expectParseError, expectResponse, launchWithMode } from './helpers';

test.describe.serial('Content-Length with Transfer-Encoding: "rewrite" mode', () => {
  let app: ElectronApplication;
  let page: Page;

  test.beforeAll(async ({ launchElectronApp, createTmpDir }) => {
    ({ app, page } = await launchWithMode({ launchElectronApp, createTmpDir }, 'rewrite'));
  });

  test.afterAll(async () => {
    if (app) {
      await closeElectronApp(app);
    }
  });

  test('reads both headers when Transfer-Encoding comes first and shows the restored Content-Length', async () => {
    await expectResponse(page, 'transfer-encoding-first', { status: 200, showsWarning: true });
  });

  test('reads both headers when Content-Length comes first and shows the restored Content-Length', async () => {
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

  test('rejects both headers after a 100 Continue, since only the first header block is rewritten', async () => {
    await expectParseError(page, 'continue-first');
  });

  test('rejects Transfer-Encoding identity with Content-Length, since only chunked is rewritten', async () => {
    await expectParseError(page, 'identity-encoding');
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
