import { test, expect } from '../../../../playwright';
import {
  buildCommonLocators,
  closeGenerateCodeDialog,
  getGeneratedSnippet,
  openRequest,
  readGeneratedSnippet,
  readResponsePreviewJson,
  selectRequestPaneTab,
  sendRequest,
  setInterpolateVariables
} from '../../../../pages';

test.describe('Generate Code URL encoding parity', () => {
  test('TC-2509: Generated cURL Snippet with Percent Sign Matches Actual Request Encoding Behavior', { tag: '@sanity' }, async ({ pageWithUserData: page }) => {
    const sentPath = '/path/endpoint?discount=25%25off';

    await openRequest(page, 'encoding-parity', 'percent-sign');
    await sendRequest(page, 200);

    await test.step('Verify the server received % encoded as %25', async () => {
      await expect.poll(() => readResponsePreviewJson(page)).toEqual({ url: sentPath });
    });

    const snippet = await getGeneratedSnippet(page);

    await test.step('Verify the snippet uses the same encoding', async () => {
      expect(snippet).toContain(`'http://localhost:8081/api/echo${sentPath}'`);
    });

    await closeGenerateCodeDialog(page);
  });

  test('TC-2511: Generate Valid cURL Snippet for URLs Containing Colon \':\' as Reserved Character', { tag: '@sanity' }, async ({ pageWithUserData: page }) => {
    await openRequest(page, 'encoding-parity', 'colon');
    const snippet = await getGeneratedSnippet(page);

    await test.step('Verify colons in the path and query are encoded as %3A', async () => {
      expect(snippet).toMatch(/^curl/);
      expect(snippet).toContain('\'http://localhost:8081/api/echo/path/api%3Av1/search?filter=status%3Aactive\'');
    });

    await closeGenerateCodeDialog(page);
  });

  test('TC-2512: Unresolved Variable Placeholders Like \'{{var}}\' Are Preserved Literally in Generated cURL Snippet', { tag: '@sanity' }, async ({ pageWithUserData: page }) => {
    const { request } = buildCommonLocators(page);

    await openRequest(page, 'encoding-parity', 'unresolved-variables');

    await test.step('Open Generate Code with interpolation off', async () => {
      await request.generateCodeButton().click();
      await setInterpolateVariables(page, false);
    });

    await test.step('Verify the placeholders are kept literally in the snippet', async () => {
      expect(await readGeneratedSnippet(page)).toContain('--url https://{{baseUrl}}/api/users/{{userId}}');
    });

    await setInterpolateVariables(page, true);
    await closeGenerateCodeDialog(page);
  });

  test('TC-2513: No Duplicate Parameters or Path Segments in cURL Snippet for URLs with Reserved Characters', { tag: '@sanity' }, async ({ pageWithUserData: page }) => {
    await openRequest(page, 'encoding-parity', 'reserved-characters');
    const snippet = await getGeneratedSnippet(page);

    await test.step('Verify the full URL has each path segment and parameter once', async () => {
      expect(snippet).toContain('\'http://localhost:8081/api/echo/path/items%5B1%5D/search?filter=%5Btype%7Cstatus%5D&config=%7Bmode%7D&time=10%3A30\'');
    });

    await closeGenerateCodeDialog(page);
  });

  test('TC-2517: Generated cURL Snippet Encoding for Plus Sign Matches Actual Request Send Behavior', { tag: '@sanity' }, async ({ pageWithUserData: page }) => {
    const sentPath = '/path/search?q=hello%2Bworld';

    await openRequest(page, 'encoding-parity', 'plus-sign');
    await sendRequest(page, 200);

    await test.step('Verify the server received + encoded as %2B', async () => {
      await expect.poll(() => readResponsePreviewJson(page)).toEqual({ url: sentPath });
    });

    const snippet = await getGeneratedSnippet(page);

    await test.step('Verify the snippet uses the same encoding', async () => {
      expect(snippet).toContain(`'http://localhost:8081/api/echo${sentPath}'`);
    });

    await closeGenerateCodeDialog(page);
  });

  test('TC-2529: URL Encoding Toggle ON Applies Identical Encoding in Both Request Send and Generate Code', { tag: '@sanity' }, async ({ pageWithUserData: page }) => {
    const { requestSettings } = buildCommonLocators(page);
    const sentPath = '/path/users/Jos%C3%A9%20%26%20co?q=a%20b%23c';

    await openRequest(page, 'encoding-parity', 'path-and-query-params');
    await selectRequestPaneTab(page, 'Settings');

    await test.step('Verify URL encoding is on', async () => {
      await expect(requestSettings.encodeUrlToggle()).toHaveAttribute('aria-checked', 'true');
    });

    await sendRequest(page, 200);

    await test.step('Verify the server received encoded path and query params', async () => {
      await expect.poll(() => readResponsePreviewJson(page)).toEqual({ url: sentPath });
    });

    const snippet = await getGeneratedSnippet(page);

    await test.step('Verify the snippet uses the same encoding', async () => {
      expect(snippet).toContain(`'http://localhost:8081/api/echo${sentPath}'`);
    });

    await closeGenerateCodeDialog(page);
  });
});
