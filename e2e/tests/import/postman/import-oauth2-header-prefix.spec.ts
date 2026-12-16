import { test, expect } from '../../../playwright';
import * as path from 'path';
import {
  closeAllCollections,
  importCollection,
  selectRequestPaneTab,
  buildCommonLocators
} from '../../../pages';
import { readTokenHeaderPrefix } from '../../../pages/request/auth';

const postmanFile = path.resolve(__dirname, 'fixtures', 'postman-import-oauth2-header-prefix.json');
const collectionName = 'OAuth2 Header Prefix';

test.describe('Import Postman Collection with OAuth2 token placement and header prefix', () => {
  test.afterEach(async ({ page }) => {
    await closeAllCollections(page);
  });

  test('TC-2663: should import an OAuth2 token added to the header with its custom header prefix', { tag: '@sanity' }, async ({ page, createTmpDir }) => {
    const { sidebar, request, auth } = buildCommonLocators(page);
    const importDir = await createTmpDir('oauth2-custom-header-prefix');

    await importCollection(page, postmanFile, importDir, { expectedCollectionName: collectionName });

    await test.step('Open the imported request Auth tab', async () => {
      await expect(sidebar.request('Custom Header Prefix')).toBeVisible();
      await sidebar.request('Custom Header Prefix').click();
      await expect(request.pane()).toBeVisible();
      await selectRequestPaneTab(page, 'Auth');
    });

    await test.step('"Add token to" shows Headers', async () => {
      await expect(auth.oauth2.tokenPlacementLabel()).toHaveText('Headers');
    });

    await test.step('Header Prefix is shown instead of Query Param Key', async () => {
      await expect(auth.oauth2.tokenHeaderPrefixField()).toBeVisible();
      await expect(auth.oauth2.tokenQueryParamKeyField()).toHaveCount(0);
    });

    await test.step('Header Prefix keeps the Postman value', async () => {
      await expect.poll(() => readTokenHeaderPrefix(page)).toBe('Token');
    });
  });

  test('TC-2664: should default OAuth2 token placement to header when addTokenTo is missing in the Postman collection', { tag: '@sanity' }, async ({ page, createTmpDir }) => {
    const { sidebar, request, auth } = buildCommonLocators(page);
    const importDir = await createTmpDir('oauth2-default-token-placement');

    await importCollection(page, postmanFile, importDir, { expectedCollectionName: collectionName });

    await test.step('Open the imported request Auth tab', async () => {
      await expect(sidebar.request('Default Token Placement')).toBeVisible();
      await sidebar.request('Default Token Placement').click();
      await expect(request.pane()).toBeVisible();
      await selectRequestPaneTab(page, 'Auth');
    });

    await test.step('Token placement defaults to Headers', async () => {
      await expect(auth.oauth2.tokenPlacementLabel()).toHaveText('Headers');
      await expect(auth.oauth2.tokenQueryParamKeyField()).toHaveCount(0);
    });

    await test.step('Header Prefix is shown with the default "Bearer" prefix', async () => {
      await expect(auth.oauth2.tokenHeaderPrefixField()).toBeVisible();
      await expect.poll(() => readTokenHeaderPrefix(page)).toBe('Bearer');
    });
  });
});
