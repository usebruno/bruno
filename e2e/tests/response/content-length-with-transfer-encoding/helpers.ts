import fs from 'fs';
import path from 'path';
import { ElectronApplication, expect, Page, test, waitForReadyPage } from '../../../playwright';
import { buildCommonLocators } from '../../../pages';

type LaunchFixtures = {
  launchElectronApp: (options?: { initUserDataPath?: string; templateVars?: Record<string, string> }) => Promise<ElectronApplication>;
  createTmpDir: (tag?: string) => Promise<string>;
};

const initUserDataPath = path.join(__dirname, 'init-user-data');
const fixtureCollectionPath = path.join(__dirname, 'fixtures', 'collection');
const COLLECTION_NAME = 'content-length-with-transfer-encoding';

/**
 * Launches an app with a copy of the fixture collection and opens the collection.
 */
export const launchWithCollection = async ({ launchElectronApp, createTmpDir }: LaunchFixtures) => {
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

export const expectResponse = async (page: Page, requestName: string, { status, showsWarning }: { status: number; showsWarning: boolean }) => {
  await test.step(`Send "${requestName}" and expect status ${status}${showsWarning ? ' with the warning' : ''}`, async () => {
    const { sidebar, request, response } = buildCommonLocators(page);
    await sidebar.request(requestName).click();
    await request.sendButton().click();
    await expect(response.statusCode()).toContainText(String(status), { timeout: 15000 });
    await expect(response.pane()).toContainText('world');
    if (showsWarning) {
      await expect(response.contentLengthWithTransferEncodingWarning()).toBeVisible();
    } else {
      await expect(response.contentLengthWithTransferEncodingWarning()).toHaveCount(0);
    }
  });
};
