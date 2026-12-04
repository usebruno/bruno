import { test, expect } from '../../../playwright';
import * as path from 'path';
import {
  buildCommonLocators,
  closeAllCollections,
  importCollection,
  readOAuth2ImplicitField,
  selectRequestPaneTab
} from '../../../pages';

test.describe('Import Postman Collection - OAuth2 Implicit Grant fields', () => {
  test.afterEach(async ({ page }) => {
    await closeAllCollections(page);
  });

  test('TC-2641: imported request keeps the OAuth2 Implicit field values from Postman', async ({ page, createTmpDir }) => {
    const postmanFile = path.resolve(__dirname, 'fixtures', 'postman-import-oauth2-implicit-fields.json');
    const { sidebar, request, auth } = buildCommonLocators(page);
    const importDir = await createTmpDir('oauth2-implicit-fields');

    await test.step('Import the Postman collection', async () => {
      await importCollection(page, postmanFile, importDir, { expectedCollectionName: 'OAuth2 Implicit Grant - Auth Req' });
      await expect(sidebar.collection('OAuth2 Implicit Grant - Auth Req')).toBeVisible();
    });

    await test.step('Open the request\'s Auth tab', async () => {
      await sidebar.request('OAuth2 Implicit Grant - Auth Request').click();
      await expect(request.pane()).toBeVisible();
      await selectRequestPaneTab(page, 'Auth');
      await expect(auth.oauth2.grantTypeDropdown()).toContainText('Implicit');
    });

    await test.step('Authorization URL, Callback URL, Client ID, Scope and State match the Postman file', async () => {
      await expect.poll(() => readOAuth2ImplicitField(page, 'authorization-url')).toBe('https://authorization-server.example.com/oauth/authorize');
      await expect.poll(() => readOAuth2ImplicitField(page, 'callback-url')).toBe('https://oauth.pstmn.io/v1/callback');
      await expect.poll(() => readOAuth2ImplicitField(page, 'client-id')).toBe('my-client-id-12345');
      await expect.poll(() => readOAuth2ImplicitField(page, 'scope')).toBe('openid profile email');
      await expect.poll(() => readOAuth2ImplicitField(page, 'state')).toBe('randomStateValue_abc123');
    });
  });
});
