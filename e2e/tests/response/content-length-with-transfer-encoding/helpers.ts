import fs from 'fs';
import path from 'path';
import { ElectronApplication, expect, Page, test, waitForReadyPage } from '../../../playwright';
import { buildCommonLocators, selectContentLengthWithTransferEncodingMode } from '../../../pages';

export type ContentLengthWithTransferEncodingMode = 'strict' | 'insecure-parser' | 'narrow-flag' | 'rewrite';

type LaunchFixtures = {
  launchElectronApp: (options?: { initUserDataPath?: string; userDataPath?: string; templateVars?: Record<string, string> }) => Promise<ElectronApplication>;
  createTmpDir: (tag?: string) => Promise<string>;
};

const initUserDataPath = path.join(__dirname, 'init-user-data');
const fixtureCollectionPath = path.join(__dirname, 'fixtures', 'collection');
const COLLECTION_NAME = 'content-length-with-transfer-encoding';

const readSavedMode = async (userDataPath: string) => {
  const saved = JSON.parse(await fs.promises.readFile(path.join(userDataPath, 'preferences.json'), 'utf-8'));
  return saved?.preferences?.beta?.['content-length-with-transfer-encoding'] ?? 'strict';
};

/**
 * Launches an app with its own user data and a copy of the fixture collection, selects the mode in
 * Preferences > Beta, waits until the main process has saved it, and opens the collection.
 */
export const launchWithMode = async ({ launchElectronApp, createTmpDir }: LaunchFixtures, mode: ContentLengthWithTransferEncodingMode) => {
  const collectionPath = await createTmpDir(`content-length-with-transfer-encoding-${mode}`);
  await fs.promises.cp(fixtureCollectionPath, collectionPath, { recursive: true });
  const userDataPath = await createTmpDir(`content-length-with-transfer-encoding-userdata-${mode}`);
  const app = await launchElectronApp({ initUserDataPath, userDataPath, templateVars: { collectionPath } });
  const page = await waitForReadyPage(app);

  await test.step(`Select the "${mode}" mode and wait for it to be saved`, async () => {
    await selectContentLengthWithTransferEncodingMode(page, mode);
    await expect.poll(() => readSavedMode(userDataPath)).toBe(mode);
  });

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
