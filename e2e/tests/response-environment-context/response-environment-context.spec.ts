import fs from 'fs';
import path from 'path';
import { test, expect } from '../../playwright';
import {
  buildCommonLocators,
  closeAllCollections,
  openCollectionFromDialog,
  openRequest,
  resetResponse,
  selectEnvironment,
  sendRequestAndWaitForResponse
} from '../../pages';
import { startLocalServer } from '../../servers';
import { initBruCollection, writeBruRequest } from '../../utils/data';

const writeEnvironmentFile = (collectionDir: string, name: string, baseUrl: string) => {
  const envDir = path.join(collectionDir, 'environments');
  fs.mkdirSync(envDir, { recursive: true });
  fs.writeFileSync(
    path.join(envDir, `${name}.bru`),
    `vars {\n  baseUrl: ${baseUrl}\n}\n`
  );
};

test.describe('Response Environment Context', () => {
  test('preserves executed environment when active environment changes and updates on re-execution', async ({
    page,
    electronApp,
    createTmpDir
  }) => {
    const { response } = buildCommonLocators(page);
    const bodyEditor = response.editorContainer();
    const collectionEnvironment = response.environmentContext.collectionEnvironment();
    const collectionName = 'response-env-context-e2e';
    let server: Awaited<ReturnType<typeof startLocalServer>> | undefined;

    try {
      // Arrange
      server = await startLocalServer((req, res) => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, path: req.url }));
      });
      const collectionDir = await createTmpDir(collectionName);
      initBruCollection(collectionDir, collectionName);
      writeEnvironmentFile(collectionDir, 'Production', `${server.url}/production`);
      writeEnvironmentFile(collectionDir, 'Development', `${server.url}/development`);
      writeBruRequest(collectionDir, 'test-request', {
        seq: 1,
        method: 'get',
        url: '{{baseUrl}}/health'
      });

      await openCollectionFromDialog(page, electronApp, collectionDir);
      await openRequest(page, collectionName, 'test-request');
      await selectEnvironment(page, 'Production', 'collection');

      const productionBody = await test.step('Execute with Production', async () => {
        await sendRequestAndWaitForResponse(page, 200);
        await expect(bodyEditor).toContainText('/production/health');
        await expect(response.environmentContext.container()).toContainText('Executed with');
        await expect(collectionEnvironment).toContainText('Collection: Production');
        return bodyEditor.innerText();
      });

      await test.step('Switch to Development without re-executing', async () => {
        await selectEnvironment(page, 'Development', 'collection');
        await expect(collectionEnvironment).toContainText('Collection: Production');
        await expect(bodyEditor).toContainText('/production/health');
        expect(await bodyEditor.innerText()).toBe(productionBody);
      });

      await test.step('Re-execute with Development', async () => {
        await resetResponse(page);
        await sendRequestAndWaitForResponse(page, 200);
        await expect(bodyEditor).toContainText('/development/health');
        await expect(collectionEnvironment).toContainText('Collection: Development');
      });
    } finally {
      server?.close();
      await closeAllCollections(page);
    }
  });
});
