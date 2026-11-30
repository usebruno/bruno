import fs from 'fs';
import path from 'path';
import { ElectronApplication, expect, Page, test, waitForReadyPage } from '../../../playwright';
import { buildCommonLocators } from '../../../pages';

type LaunchFixtures = {
  launchElectronApp: (options?: { initUserDataPath?: string; templateVars?: Record<string, string> }) => Promise<ElectronApplication>;
  createTmpDir: (tag?: string) => Promise<string>;
};

const defaultInitUserDataPath = path.join(__dirname, 'init-user-data');
const fixtureCollectionPath = path.join(__dirname, 'fixtures', 'collection');
const COLLECTION_NAME = 'content-length-with-transfer-encoding';

/**
 * Launches an app with a copy of the fixture collection and opens the collection.
 */
export const launchWithCollection = async (
  { launchElectronApp, createTmpDir }: LaunchFixtures,
  { initUserDataPath = defaultInitUserDataPath }: { initUserDataPath?: string } = {}
) => {
  const collectionPath = await createTmpDir('content-length-with-transfer-encoding');
  await fs.promises.cp(fixtureCollectionPath, collectionPath, { recursive: true });
  const app = await launchElectronApp({ initUserDataPath, templateVars: { collectionPath } });
  const page = await waitForReadyPage(app);

  await test.step('Open the collection', async () => {
    const { sidebar } = buildCommonLocators(page);
    await expect(sidebar.collection(COLLECTION_NAME)).toBeVisible();
    await sidebar.collection(COLLECTION_NAME).click();
  });

  return { app, page };
};

const sendFromSidebar = async (page: Page, requestName: string) => {
  const { sidebar, request } = buildCommonLocators(page);
  await sidebar.request(requestName).click();
  await request.sendButton().click();
};

/**
 * Sends a `connection-*` request and returns which server connection served it. Waits for a request number
 * above the previous one, so a repeated connection id is never read from an earlier response.
 */
export const sendAndReadConnection = async (page: Page, requestName: string, previousRequestNumber: number) => {
  return test.step(`Send "${requestName}" and read which connection served it`, async () => {
    const { response } = buildCommonLocators(page);
    await sendFromSidebar(page, requestName);
    const readReport = async () => {
      const text = await response.pane().innerText();
      const connection = /"connection":\s*(\d+)/.exec(text);
      const request = /"request":\s*(\d+)/.exec(text);
      return { connection: connection ? Number(connection[1]) : 0, request: request ? Number(request[1]) : 0 };
    };
    await expect.poll(async () => (await readReport()).request, { timeout: 15000 }).toBeGreaterThan(previousRequestNumber);
    return readReport();
  });
};

export const expectParseError = async (page: Page, requestName: string) => {
  await test.step(`Send "${requestName}" and expect a parse error`, async () => {
    const { response } = buildCommonLocators(page);
    await sendFromSidebar(page, requestName);
    await expect(response.errorMessage()).toContainText('Parse Error', { timeout: 15000 });
    await expect(response.contentLengthWithTransferEncodingWarning()).toHaveCount(0);
  });
};

export const expectResponse = async (page: Page, requestName: string, { status, showsWarning }: { status: number; showsWarning: boolean }) => {
  await test.step(`Send "${requestName}" and expect status ${status}${showsWarning ? ' with the warning' : ''}`, async () => {
    const { response } = buildCommonLocators(page);
    await sendFromSidebar(page, requestName);
    await expect(response.statusCode()).toContainText(String(status), { timeout: 15000 });
    await expect(response.pane()).toContainText('world');
    if (showsWarning) {
      await expect(response.contentLengthWithTransferEncodingWarning()).toBeVisible();
    } else {
      await expect(response.contentLengthWithTransferEncodingWarning()).toHaveCount(0);
    }
  });
};
