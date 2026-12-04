import { test, expect } from '../../../playwright';
import * as path from 'path';
import { buildCommonLocators, closeAllCollections, importCollection, selectRequestPaneTab } from '../../../pages';
import { AUTH_MODE_LABELS } from '../../../constants';

test.describe('Import Postman Collection - OAuth2 Implicit Grant', () => {
  test.afterEach(async ({ page }) => {
    await closeAllCollections(page);
  });

  test('TC-2640: imported request keeps OAuth 2.0 auth with the Implicit grant type', async ({ page, createTmpDir }) => {
    const postmanFile = path.resolve(__dirname, 'fixtures', 'postman-import-oauth2-implicit-grant-collection.json');
    const { sidebar, request, auth } = buildCommonLocators(page);
    const importDir = await createTmpDir('oauth2-implicit-grant');

    await test.step('Import the Postman collection', async () => {
      await importCollection(page, postmanFile, importDir, { expectedCollectionName: 'OAuth2 Implicit Grant Collection' });
    });

    await test.step('Collection imports successfully', async () => {
      await expect(sidebar.collection('OAuth2 Implicit Grant Collection')).toBeVisible();
      await expect(sidebar.request('Implicit Grant Request')).toBeVisible();
    });

    await test.step('Open the request\'s Auth tab', async () => {
      await sidebar.request('Implicit Grant Request').click();
      await expect(request.pane()).toBeVisible();
      await selectRequestPaneTab(page, 'Auth');
    });

    await test.step('Auth type is OAuth 2.0 and grant type is Implicit, not Client Credentials', async () => {
      await expect(auth.modeLabel()).toContainText(AUTH_MODE_LABELS.OAUTH2);
      await expect(auth.oauth2.grantTypeDropdown()).toContainText('Implicit');
      await expect(auth.oauth2.grantTypeDropdown()).not.toContainText('Client Credentials');
    });
  });
});
