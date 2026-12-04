import { test, expect } from '../../../playwright';
import { buildCommonLocators, openRequest, sendRequest } from '../../../pages';

const COLLECTION_NAME = 'content-length-with-transfer-encoding';

test.describe('Responses with both Content-Length and Transfer-Encoding', () => {
  test('reads a response with both headers', async ({ pageWithUserData: page }) => {
    const { response } = buildCommonLocators(page);
    await openRequest(page, COLLECTION_NAME, 'transfer-encoding-first');
    await sendRequest(page, 200);
    await expect(response.pane()).toContainText('world');
  });

  test('reads a 500 response with both headers', async ({ pageWithUserData: page }) => {
    const { response } = buildCommonLocators(page);
    await openRequest(page, COLLECTION_NAME, 'server-error');
    await sendRequest(page, 500);
    await expect(response.pane()).toContainText('world');
  });

  test('follows a redirect with both headers', async ({ pageWithUserData: page }) => {
    const { response } = buildCommonLocators(page);
    await openRequest(page, COLLECTION_NAME, 'redirect');
    await sendRequest(page, 200);
    await expect(response.pane()).toContainText('world');
  });

  for (const requestName of ['uppercase-header-names', 'lowercase-header-names']) {
    test(`reads a response with both headers in ${requestName}`, async ({ pageWithUserData: page }) => {
      const { response } = buildCommonLocators(page);
      await openRequest(page, COLLECTION_NAME, requestName);
      await sendRequest(page, 200);
      await expect(response.pane()).toContainText('world');
    });
  }

  for (const requestName of ['gzip-then-chunked', 'chunked-then-gzip', 'gzip-only', 'compress-only', 'deflate-only', 'identity-only']) {
    test(`ignores Content-Length when Transfer-Encoding is ${requestName}`, async ({ pageWithUserData: page }) => {
      const { response } = buildCommonLocators(page);
      await openRequest(page, COLLECTION_NAME, requestName);
      await sendRequest(page, 200);
      await expect(response.pane()).toContainText('world');
    });
  }
});
