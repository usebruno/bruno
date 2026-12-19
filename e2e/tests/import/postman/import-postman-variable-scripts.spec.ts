import { test, expect } from '../../../playwright';
import * as path from 'path';
import {
  closeAllCollections,
  importCollection,
  selectScriptSubTab,
  buildCommonLocators
} from '../../../pages';

const postmanFile = path.resolve(__dirname, 'fixtures', 'postman-import-variable-scripts.json');
const collectionName = 'Postman Variable Scripts';

test.describe('Import Postman Collection with global and collection variable scripts', () => {
  test.afterEach(async ({ page }) => {
    await closeAllCollections(page);
  });

  test('TC-2693: should translate pm.globals.unset and pm.globals.clear to bru global env var functions', { tag: '@sanity' }, async ({ page, createTmpDir }) => {
    const { sidebar, request, codeMirror } = buildCommonLocators(page);
    const importDir = await createTmpDir('postman-global-variables');

    await importCollection(page, postmanFile, importDir, { expectedCollectionName: collectionName });

    await test.step('Open the imported request', async () => {
      await expect(sidebar.request('Global Variables')).toBeVisible();
      await sidebar.request('Global Variables').click();
      await expect(request.pane()).toBeVisible();
    });

    await test.step('pm.globals.unset is translated to bru.deleteGlobalEnvVar', async () => {
      await selectScriptSubTab(page, 'pre-request');
      const editor = codeMirror.byTestId('pre-request-script-editor');
      await expect(editor).toContainText('bru.deleteGlobalEnvVar(\'token\');');
      await expect(editor).not.toContainText('pm.globals');
    });

    await test.step('pm.globals.clear is translated to bru.deleteAllGlobalEnvVars', async () => {
      await selectScriptSubTab(page, 'post-response');
      const editor = codeMirror.byTestId('post-response-script-editor');
      await expect(editor).toContainText('bru.deleteAllGlobalEnvVars();');
      await expect(editor).not.toContainText('pm.globals');
    });
  });

  test('TC-2692: should translate pm.collectionVariables set, unset, clear and toObject to bru collection var functions', { tag: '@sanity' }, async ({ page, createTmpDir }) => {
    const { sidebar, request, codeMirror } = buildCommonLocators(page);
    const importDir = await createTmpDir('postman-collection-variables');

    await importCollection(page, postmanFile, importDir, { expectedCollectionName: collectionName });

    await test.step('Open the imported request', async () => {
      await expect(sidebar.request('Collection Variables')).toBeVisible();
      await sidebar.request('Collection Variables').click();
      await expect(request.pane()).toBeVisible();
    });

    await test.step('pm.collectionVariables.set and unset are translated', async () => {
      await selectScriptSubTab(page, 'pre-request');
      const editor = codeMirror.byTestId('pre-request-script-editor');
      await expect(editor).toContainText('bru.setCollectionVar(\'userId\', \'42\');');
      await expect(editor).toContainText('bru.deleteCollectionVar(\'sessionId\');');
      await expect(editor).not.toContainText('pm.collectionVariables');
    });

    await test.step('pm.collectionVariables.clear and toObject are translated', async () => {
      await selectScriptSubTab(page, 'post-response');
      const editor = codeMirror.byTestId('post-response-script-editor');
      await expect(editor).toContainText('bru.deleteAllCollectionVars();');
      await expect(editor).toContainText('const vars = bru.getAllCollectionVars();');
      await expect(editor).not.toContainText('pm.collectionVariables');
    });
  });
});
