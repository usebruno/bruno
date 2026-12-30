import path from 'path';
import fs from 'fs';
import { test, expect, closeElectronApp } from '../../playwright';
import {
  createCollection,
  createRequest,
  openRequest,
  buildCommonLocators
} from '../../pages';
import { waitForReadyPage } from '../../utils';
import { buildTabGroupSwitcherLocators, openTabGroupSwitcher } from '../../pages/app-shell/tab-group-switcher';

const WORKSPACE_YML_WORKSPACEB = [
  'opencollection: 1.0.0',
  'info:',
  '  name: WorkspaceB',
  '  type: workspace',
  'collections:',
  'specs: []',
  'docs: \'\'',
  ''
].join('\n');

test.describe('Close tab stays in workspace', () => {
  test('after closing last request tab in WorkspaceB, active tab is not from WorkspaceA and workspace stays WorkspaceB', async ({
    launchElectronApp,
    createTmpDir
  }) => {
    const userDataPath = await createTmpDir('close-tab-two-workspace');
    const colAPath = await createTmpDir('col-a');
    const colBPath = await createTmpDir('col-b');
    const workspaceBPath = await createTmpDir('workspace-b');
    fs.writeFileSync(path.join(workspaceBPath, 'workspace.yml'), WORKSPACE_YML_WORKSPACEB);

    let app;
    try {
      app = await launchElectronApp({ userDataPath });
      const page = await waitForReadyPage(app);

      await test.step('Create ColA/ReqA in default workspace and open ReqA', async () => {
        await createCollection(page, 'ColA', colAPath);
        await createRequest(page, 'ReqA', 'ColA', { url: 'https://echo.usebruno.com', method: 'GET' });
        await openRequest(page, 'ColA', 'ReqA');
        const locators = buildCommonLocators(page);
        await expect(locators.tabs.activeRequestTab()).toContainText('ReqA');
        await locators.request.sendButton().click();
        await expect(locators.response.statusCode()).toBeVisible({ timeout: 10000 });
      });

      await test.step('Stub open-dialog and switch to WorkspaceB', async () => {
        await app.evaluate(
          ({ dialog }, targetPath: string) => {
            (dialog as { showOpenDialog: typeof dialog.showOpenDialog }).showOpenDialog = () =>
              Promise.resolve({ canceled: false, filePaths: [targetPath] });
          },
          workspaceBPath
        );
        await page.getByTestId('workspace-menu').click();
        await page.locator('.dropdown-item').filter({ hasText: 'Open workspace' }).click();
        await expect(page.getByTestId('workspace-name')).toHaveText('WorkspaceB', { timeout: 10000 });
      });

      await test.step('Create ColB/ReqB in WorkspaceB and open ReqB', async () => {
        await createCollection(page, 'ColB', colBPath);
        await createRequest(page, 'ReqB', 'ColB', { url: 'https://echo.usebruno.com', method: 'GET' });
        await openRequest(page, 'ColB', 'ReqB');
        const locators = buildCommonLocators(page);
        await expect(locators.tabs.activeRequestTab()).toContainText('ReqB');
        await locators.request.sendButton().click();
        await expect(locators.response.statusCode()).toBeVisible({ timeout: 10000 });
      });

      await test.step('Close ReqB tab', async () => {
        const locators = buildCommonLocators(page);
        await locators.tabs.closeTab('ReqB').click({ force: true });
      });

      await test.step('Active tab must not show ReqA and workspace must still be WorkspaceB', async () => {
        const locators = buildCommonLocators(page);
        const activeTab = locators.tabs.activeRequestTab();
        await expect(activeTab).toBeVisible({ timeout: 5000 });
        await expect(activeTab).not.toContainText('ReqA');
        await expect(page.getByTestId('workspace-name')).toHaveText('WorkspaceB');
      });
    } finally {
      if (app) await closeElectronApp(app);
    }
  });

  test('Tab group switcher shows per-collection tab counts and shows a collection\'s tabs', async ({
    launchElectronApp,
    createTmpDir
  }) => {
    const userDataPath = await createTmpDir('collection-switcher');
    const colAPath = await createTmpDir('switcher-col-a');
    const colBPath = await createTmpDir('switcher-col-b');

    let app;
    try {
      app = await launchElectronApp({ userDataPath });
      const page = await waitForReadyPage(app);
      const locators = buildCommonLocators(page);
      const switcher = buildTabGroupSwitcherLocators(page);
      const breadcrumbRoot = page.getByTestId('workspace-switcher-name');

      await test.step('Create SwitchColA with two open requests and SwitchColB with one', async () => {
        await createCollection(page, 'SwitchColA', colAPath);
        await createRequest(page, 'SwitchReqA1', 'SwitchColA', { url: 'https://echo.usebruno.com', method: 'GET' });
        await createRequest(page, 'SwitchReqA2', 'SwitchColA', { url: 'https://echo.usebruno.com', method: 'GET' });
        await openRequest(page, 'SwitchColA', 'SwitchReqA1', { persist: true });
        await openRequest(page, 'SwitchColA', 'SwitchReqA2', { persist: true });

        await createCollection(page, 'SwitchColB', colBPath);
        await createRequest(page, 'SwitchReqB1', 'SwitchColB', { url: 'https://echo.usebruno.com', method: 'GET' });
        await openRequest(page, 'SwitchColB', 'SwitchReqB1', { persist: true });

        await expect(breadcrumbRoot).toHaveText('SwitchColB');
      });

      let colATabCount = 0;

      await test.step('All tabs shows both collections\' tabs, and the switcher counts each collection', async () => {
        await expect(locators.tabs.requestTab('SwitchReqA1')).toBeVisible();
        await expect(locators.tabs.requestTab('SwitchReqB1')).toBeVisible();

        await openTabGroupSwitcher(page);
        await expect(switcher.collectionRow('SwitchColB')).toBeVisible();
        colATabCount = parseInt(await switcher.collectionRowCount('SwitchColA').innerText(), 10);
        expect(colATabCount).toBeGreaterThanOrEqual(2);
      });

      await test.step('Picking SwitchColA shows only its tabs and focuses one of them', async () => {
        await switcher.collectionRow('SwitchColA').click();

        await expect(breadcrumbRoot).toHaveText('SwitchColA');
        await expect(switcher.button()).toContainText('SwitchColA');
        await expect(locators.tabs.allRequestTabs()).toHaveCount(colATabCount);
        await expect(locators.tabs.requestTab('SwitchReqB1')).toHaveCount(0);
      });

      await test.step('Closing a SwitchColA tab lowers its count', async () => {
        await locators.tabs.closeTab('SwitchReqA2').click({ force: true });
        await expect(locators.tabs.requestTab('SwitchReqA2')).toHaveCount(0);

        await openTabGroupSwitcher(page);
        await expect(switcher.collectionRowCount('SwitchColA')).toHaveText(`${colATabCount - 1} ${colATabCount - 1 === 1 ? 'tab' : 'tabs'}`);
      });
    } finally {
      if (app) await closeElectronApp(app);
    }
  });
});
