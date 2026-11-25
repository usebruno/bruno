import { closeElectronApp, ElectronApplication, Page, test } from '../../../playwright';
import { expectParseError, expectResponse, launchWithMode } from './helpers';

test.describe.serial('Content-Length with Transfer-Encoding: "strict" mode', () => {
  let app: ElectronApplication;
  let page: Page;

  test.beforeAll(async ({ launchElectronApp, createTmpDir }) => {
    ({ app, page } = await launchWithMode({ launchElectronApp, createTmpDir }, 'strict'));
  });

  test.afterAll(async () => {
    if (app) {
      await closeElectronApp(app);
    }
  });

  test('rejects both headers when Transfer-Encoding comes first', async () => {
    await expectParseError(page, 'transfer-encoding-first');
  });

  test('rejects both headers when Content-Length comes first', async () => {
    await expectParseError(page, 'content-length-first');
  });

  test('rejects both headers sent with lowercase names', async () => {
    await expectParseError(page, 'lowercase-names');
  });

  test('rejects a 500 response with both headers', async () => {
    await expectParseError(page, 'server-error');
  });

  test('rejects a redirect with both headers', async () => {
    await expectParseError(page, 'redirect');
  });

  test('rejects both headers after a 100 Continue', async () => {
    await expectParseError(page, 'continue-first');
  });

  test('rejects Transfer-Encoding identity with Content-Length', async () => {
    await expectParseError(page, 'identity-encoding');
  });

  test('rejects both headers with bare line endings', async () => {
    await expectParseError(page, 'bare-line-endings');
  });

  test('reads a response with only Content-Length', async () => {
    await expectResponse(page, 'content-length-only', { status: 200, showsWarning: false });
  });

  test('reads a response with only Transfer-Encoding', async () => {
    await expectResponse(page, 'transfer-encoding-only', { status: 200, showsWarning: false });
  });
});
