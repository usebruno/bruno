import path from 'path';
import { test, expect, closeElectronApp } from '../../../playwright';
import { buildCommonLocators, openRequest, selectResponsePaneTab, sendRequestAndWaitForResponse } from '../../../pages';
import { initBruCollection, waitForReadyPage, writeBruRequest } from '../../../utils';
import { startLocalServer } from '../../../servers';

const COLLECTION_NAME = 'HeadersSort';

// The server sends these in a deliberately unsorted order.
const ARRIVAL_ORDER = ['x-zulu', 'x-alpha', 'x-middle'];
const A_TO_Z = ['x-alpha', 'x-middle', 'x-zulu'];
const Z_TO_A = ['x-zulu', 'x-middle', 'x-alpha'];

test.describe('Response headers sort', () => {
  test('cycles A-Z, Z-A and arrival order, and keeps the choice for the next request', async ({ launchElectronApp, createTmpDir }) => {
    const localServer = await startLocalServer((_req, res) => {
      res.writeHead(200, ['X-Zulu', '1', 'X-Alpha', '2', 'X-Middle', '3', 'Content-Type', 'text/plain']);
      res.end('ok');
    });
    const collectionDir = path.join(await createTmpDir('headers-sort'), COLLECTION_NAME);
    initBruCollection(collectionDir, COLLECTION_NAME);
    writeBruRequest(collectionDir, 'first', { seq: 1, url: localServer.url });
    writeBruRequest(collectionDir, 'second', { seq: 2, url: localServer.url });

    const app = await launchElectronApp({
      initUserDataPath: path.join(__dirname, 'init-user-data'),
      templateVars: { collectionPath: collectionDir.split(path.sep).join('/') }
    });
    const page = await waitForReadyPage(app);
    const { response } = buildCommonLocators(page);
    const sentHeaderNames = async () => (await response.headerNames().allTextContents())
      .map((name) => name.toLowerCase())
      .filter((name) => ARRIVAL_ORDER.includes(name));

    try {
      await openRequest(page, COLLECTION_NAME, 'first');
      await sendRequestAndWaitForResponse(page, 200);
      await selectResponsePaneTab(page, 'Headers');

      await test.step('Headers start in arrival order', async () => {
        await expect(response.headersSortButton()).toHaveAttribute('title', 'Sort headers A-Z');
        expect(await sentHeaderNames()).toEqual(ARRIVAL_ORDER);
      });

      await test.step('The first click sorts A-Z', async () => {
        await response.headersSortButton().click();
        await expect(response.headersSortButton()).toHaveAttribute('title', 'Sort headers Z-A');
        expect(await sentHeaderNames()).toEqual(A_TO_Z);
      });

      await test.step('The second click sorts Z-A', async () => {
        await response.headersSortButton().click();
        await expect(response.headersSortButton()).toHaveAttribute('title', 'Clear header sort');
        expect(await sentHeaderNames()).toEqual(Z_TO_A);
      });

      await test.step('A sorted order is kept for the next request', async () => {
        await openRequest(page, COLLECTION_NAME, 'second');
        await sendRequestAndWaitForResponse(page, 200);
        await selectResponsePaneTab(page, 'Headers');
        await expect(response.headersSortButton()).toHaveAttribute('title', 'Clear header sort');
        expect(await sentHeaderNames()).toEqual(Z_TO_A);
      });

      await test.step('The third click restores arrival order', async () => {
        await response.headersSortButton().click();
        await expect(response.headersSortButton()).toHaveAttribute('title', 'Sort headers A-Z');
        expect(await sentHeaderNames()).toEqual(ARRIVAL_ORDER);
      });
    } finally {
      await closeElectronApp(app);
      localServer.close();
    }
  });
});
