import { test, expect } from '../../../playwright';
import {
  buildCollectionHttpLocators,
  buildCommonLocators,
  buildRequestTabsLocators,
  closeAllCollections,
  createCollection,
  createFolder,
  createRequest,
  openRequest,
  selectAuthMode,
  selectCollectionPaneTab,
  selectRequestPaneTab,
  selectResponsePaneTab,
  sendRequest,
  typeIntoField
} from '../../../pages';
import { AUTH_MODE_LABELS } from '../../../constants';

const DEFAULT_SENT_HEADERS: Array<[string, string | RegExp]> = [
  ['Accept', 'application/json, text/plain, */*'],
  ['User-Agent', /^bruno-runtime\/\S+$/],
  ['Accept-Encoding', 'gzip, compress, deflate, br'],
  ['Host', 'testbench-sanity.usebruno.com'],
  ['Connection', 'keep-alive']
];

test.afterEach(async ({ page }) => {
  await closeAllCollections(page);
});

test('Request inherits No Auth from the folder — collection Bearer Token is overridden', async ({ page, createTmpDir }) => {
  const collectionName = 'folder-no-auth-inheritance';
  const locators = buildCommonLocators(page);

  await test.step('Create a collection', async () => {
    await createCollection(page, collectionName, await createTmpDir());
  });

  await test.step('Pin the collection HTTP version to HTTP/1.1', async () => {
    const http = buildCollectionHttpLocators(page);
    const tabs = buildRequestTabsLocators(page);
    await selectCollectionPaneTab(page, 'http');
    await http.versionTrigger().click();
    await http.versionOption('HTTP/1.1').click();
    await expect(http.versionTrigger()).toContainText('HTTP/1.1');
    await http.saveBtn().click();
    await expect(tabs.tabDraftIndicator(tabs.collectionSettingsTab())).toBeHidden();
  });

  await test.step('Set auth type for the collection as Bearer Token', async () => {
    await locators.paneTabs.collectionSettingsTab('auth').click();
    await selectAuthMode(page, AUTH_MODE_LABELS.BEARER);
    await typeIntoField(page, 'Token', 'your_secret_token');
    await page.getByRole('button', { name: 'Save' }).click();
  });

  await test.step('Create folder-1 inside the collection and set auth type for folder-1 as No Auth', async () => {
    await createFolder(page, 'folder-1', collectionName, true);
    await locators.sidebar.folder('folder-1').dblclick();
    await locators.paneTabs.folderSettingsTab('auth').click();
    await selectAuthMode(page, AUTH_MODE_LABELS.NONE);
    await page.getByRole('button', { name: 'Save' }).click();
  });

  await test.step(`Create an HTTP request inside folder-1 and verify its auth mode defaults to Inherit`, async () => {
    const requestName = 'http-request-1';
    await createRequest(page, requestName, 'folder-1', {
      inFolder: true,
      requestType: 'http',
      method: 'GET',
      url: 'https://testbench-sanity.usebruno.com/api/auth/bearer/protected'
    });
    await openRequest(page, collectionName, requestName);
    await selectRequestPaneTab(page, 'Auth');
    await expect(locators.auth.modeSelector()).toContainText(AUTH_MODE_LABELS.INHERIT);
  });

  await test.step('Send the request and open the Timeline tab', async () => {
    await sendRequest(page);
    await selectResponsePaneTab(page, 'Timeline');
  });

  await test.step('Verify the response status code is 401 Unauthorized', async () => {
    await expect(locators.response.statusCode()).toContainText('401 Unauthorized');
  });

  await test.step('Open the latest timeline entry and verify no Authorization header & only the default headers were sent', async () => {
    const timelineItem = locators.timeline.lastItem();
    await locators.timeline.itemHeader(timelineItem).click();
    for (const [name, value] of DEFAULT_SENT_HEADERS) {
      await expect(locators.timeline.headerRow(timelineItem, name), `header "${name}"`).toHaveCount(1);
      await expect(locators.timeline.headerValue(timelineItem, name), `header "${name}"`).toHaveText(value);
    }
    await expect(locators.timeline.headerRow(timelineItem, 'Authorization')).toHaveCount(0);
    await locators.timeline.clearButton().click();
  });

  await test.step('Change folder-1 auth type to Bearer Token with the expected token', async () => {
    await locators.sidebar.folder('folder-1').dblclick();
    await locators.paneTabs.folderSettingsTab('auth').click();
    await selectAuthMode(page, AUTH_MODE_LABELS.BEARER);
    await typeIntoField(page, 'Token', 'your_secret_token');
    await page.getByRole('button', { name: 'Save' }).click();
  });

  await test.step('Send the request again and verify the response status code is 200', async () => {
    await openRequest(page, collectionName, 'http-request-1');
    await sendRequest(page);
    await selectResponsePaneTab(page, 'Timeline');
    await expect(locators.response.statusCode()).toContainText('200');
  });

  await test.step('Open the latest timeline entry and verify the Bearer token was sent', async () => {
    const timelineItem = locators.timeline.lastItem();
    await locators.timeline.itemHeader(timelineItem).click();
    await expect(timelineItem).toContainText('Bearer your_secret_token');
  });
});
