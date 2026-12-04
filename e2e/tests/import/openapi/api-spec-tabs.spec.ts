import {
  test,
  expect,
  closeElectronApp,
  Page,
  ElectronApplication
} from '../../../playwright';
import * as fs from 'fs';
import * as path from 'path';
import { waitForReadyPage, waitForSnapshotApiSpecTabs } from '../../../utils';
import { buildCommonLocators, createTransientRequest, closeAllTabs, openRequest } from '../../../pages';
import {
  openApiSpecFromDialog,
  openApiSpecSidebarItem,
  createApiSpec,
  buildApiSpecPanelLocators,
  typeIntoApiSpecEditor,
  pressSaveShortcut,
  closeOtherTabsFrom,
  closeApiSpecTab,
  removeApiSpecFromWorkspace,
  removeAllApiSpecsFromWorkspace,
  expandApiSpecsSection
} from '../../../pages/api-spec';

const FIRST_SPEC = { file: 'openapi-comprehensive.yaml', name: 'Comprehensive API Test Collection' };
const SECOND_SPEC = { file: 'openapi-path-grouping.json', name: 'Path Grouping Test API' };
const EDITABLE_SPEC = { file: 'openapi-with-examples.yaml', name: 'API with Examples' };
const SIMPLE_SPEC = { file: 'openapi-simple.json', name: 'Simple Test API' };
const EDIT_MARKER = '# edited from the spec editor\n';
const SPEC_A_MARKER = '# edit for spec A only\n';
const SPEC_B_MARKER = '# edit for spec B only\n';

const PRELOADED_COLLECTION = 'api-spec-collection-tabs';
const PRELOADED_REQUEST = 'ping';
const PRELOADED_REQUEST_B = 'echo';
const PRELOADED_REQUEST_B_URL = 'https://echo.usebruno.com/get';

const fixture = (name: string) => path.resolve(__dirname, 'fixtures', name);

test.describe('API specs open as workspace tabs', () => {
  test.beforeAll(async ({ electronApp }) => {
    await electronApp.evaluate(({ dialog }) => {
      (dialog as any).__savedShowOpenDialogForTabs = dialog.showOpenDialog;
    });
  });

  test.afterEach(async ({ page }) => {
    await removeAllApiSpecsFromWorkspace(page);
    await closeAllTabs(page);
  });

  test.afterAll(async ({ electronApp }) => {
    await electronApp.evaluate(({ dialog }) => {
      dialog.showOpenDialog = (dialog as any).__savedShowOpenDialogForTabs;
      delete (dialog as any).__savedShowOpenDialogForTabs;
    });
  });

  test('opens the picked spec as a tab straight away, without a trip to the sidebar', async ({
    page,
    electronApp
  }) => {
    const locators = buildCommonLocators(page);
    const { sidebarItem } = buildApiSpecPanelLocators(page);

    await openApiSpecFromDialog(page, electronApp, fixture(FIRST_SPEC.file));

    await expect(locators.tabs.requestTab(FIRST_SPEC.file)).toBeVisible();
    await expect(locators.tabs.activeRequestTab()).toContainText(FIRST_SPEC.file);
    await expect(sidebarItem(FIRST_SPEC.name)).toHaveClass(/active/);
  });

  test('opens a newly created spec as a tab straight away', async ({ page, electronApp, createTmpDir }) => {
    const locators = buildCommonLocators(page);
    const { sidebarItem, specEditor } = buildApiSpecPanelLocators(page);
    const specsDir = await createTmpDir('api-spec-create');

    await createApiSpec(page, electronApp, 'created-spec', specsDir);

    await expect(locators.tabs.requestTab('created-spec.yaml')).toBeVisible();
    await expect(locators.tabs.activeRequestTab()).toContainText('created-spec.yaml');
    await expect(specEditor()).toHaveCount(1);
    await expect(sidebarItem('created-spec')).toBeVisible();
  });

  test('focuses the tab it already opened when the same spec is picked again', async ({
    page,
    electronApp
  }) => {
    const locators = buildCommonLocators(page);

    await openApiSpecFromDialog(page, electronApp, fixture(FIRST_SPEC.file));
    await expect(locators.tabs.requestTab(FIRST_SPEC.file)).toHaveCount(1);

    await openApiSpecFromDialog(page, electronApp, fixture(FIRST_SPEC.file));

    await expect(locators.tabs.requestTab(FIRST_SPEC.file)).toHaveCount(1);
    await expect(locators.tabs.activeRequestTab()).toContainText(FIRST_SPEC.file);
  });

  test('opens two specs as two tabs the user can switch between, and closing one keeps the other and the sidebar entry', async ({
    page,
    electronApp,
    createTmpDir
  }) => {
    const locators = buildCommonLocators(page);
    const { sidebarItem } = buildApiSpecPanelLocators(page);

    const specsDir = await createTmpDir('api-spec-two-tabs');
    const firstPath = path.join(specsDir, FIRST_SPEC.file);
    const secondPath = path.join(specsDir, SECOND_SPEC.file);
    fs.copyFileSync(fixture(FIRST_SPEC.file), firstPath);
    fs.copyFileSync(fixture(SECOND_SPEC.file), secondPath);

    await openApiSpecFromDialog(page, electronApp, firstPath);
    await expect(sidebarItem(FIRST_SPEC.name)).toBeVisible();

    await openApiSpecFromDialog(page, electronApp, secondPath);
    await expect(sidebarItem(SECOND_SPEC.name)).toBeVisible();

    await openApiSpecSidebarItem(page, FIRST_SPEC.name);
    const firstTab = locators.tabs.requestTab(FIRST_SPEC.file);
    await expect(firstTab).toBeVisible();

    await openApiSpecSidebarItem(page, SECOND_SPEC.name);
    const secondTab = locators.tabs.requestTab(SECOND_SPEC.file);
    await expect(secondTab).toBeVisible();
    await expect(firstTab).toBeVisible();

    await expect(sidebarItem(SECOND_SPEC.name)).toHaveAttribute('data-selected', 'true');
    await expect(sidebarItem(FIRST_SPEC.name)).not.toHaveAttribute('data-selected', 'true');

    await firstTab.click();
    await expect(sidebarItem(FIRST_SPEC.name)).toHaveAttribute('data-selected', 'true');
    await expect(sidebarItem(SECOND_SPEC.name)).not.toHaveAttribute('data-selected', 'true');

    await closeApiSpecTab(page, FIRST_SPEC.file);

    await expect(firstTab).toHaveCount(0);
    await expect(secondTab).toBeVisible();
    await expect(sidebarItem(FIRST_SPEC.name)).toBeVisible();
  });

  test('TC-7373: Verify saving a spec tab writes the edit to the spec file', { tag: '@sanity' }, async ({
    page,
    electronApp,
    createTmpDir
  }) => {
    const locators = buildCommonLocators(page);
    const { sidebarItem, specEditor, tabUnsavedMarker } = buildApiSpecPanelLocators(page);

    const tmpDir = await createTmpDir('api-spec-keyboard-save');
    const specPath = path.join(tmpDir, EDITABLE_SPEC.file);
    fs.copyFileSync(fixture(EDITABLE_SPEC.file), specPath);

    await openApiSpecFromDialog(page, electronApp, specPath);
    await openApiSpecSidebarItem(page, EDITABLE_SPEC.name);
    await expect(locators.tabs.requestTab(EDITABLE_SPEC.file)).toBeVisible();
    await expect(specEditor()).toHaveCount(1);

    await test.step('Edit the spec in the tab and save', async () => {
      await typeIntoApiSpecEditor(page, EDIT_MARKER);
      await expect(tabUnsavedMarker(EDITABLE_SPEC.file)).toHaveClass(/has-changes/);
      await pressSaveShortcut(page);
    });

    await test.step('Verify that the edit is written to the spec file and the tab is clean', async () => {
      await expect(tabUnsavedMarker(EDITABLE_SPEC.file)).not.toHaveClass(/has-changes/);
      await expect.poll(() => fs.readFileSync(specPath, 'utf8').startsWith(EDIT_MARKER)).toBe(true);
      await expect(sidebarItem(EDITABLE_SPEC.name)).toBeVisible();
    });
  });

  test('TC-7368: Verify sidebar spec opens as a workspace tab named with the file name', { tag: '@sanity' }, async ({
    page,
    electronApp
  }) => {
    const locators = buildCommonLocators(page);
    const { specTabContent } = buildApiSpecPanelLocators(page);

    await test.step('Add the API spec to the sidebar and close the tab it opens', async () => {
      await openApiSpecFromDialog(page, electronApp, fixture(SIMPLE_SPEC.file));
      await closeApiSpecTab(page, SIMPLE_SPEC.file);
    });

    await test.step('Click the API spec in the sidebar', async () => {
      await openApiSpecSidebarItem(page, SIMPLE_SPEC.name);
    });

    await test.step('Verify that the tab opens with the file name', async () => {
      await expect(locators.tabs.requestTab(SIMPLE_SPEC.file)).toBeVisible();
      await expect(locators.tabs.activeRequestTab()).toHaveText(SIMPLE_SPEC.file);
      await expect(locators.tabs.scrollContainer()).toBeVisible();
      await expect(specTabContent()).toBeVisible();
    });
  });

  test('TC-7370: Verify a second spec opens beside the first instead of replacing it', { tag: '@sanity' }, async ({
    page,
    electronApp,
    createTmpDir
  }) => {
    const locators = buildCommonLocators(page);
    const specsDir = await createTmpDir('api-spec-beside');
    const firstPath = path.join(specsDir, FIRST_SPEC.file);
    const secondPath = path.join(specsDir, SECOND_SPEC.file);
    fs.copyFileSync(fixture(FIRST_SPEC.file), firstPath);
    fs.copyFileSync(fixture(SECOND_SPEC.file), secondPath);

    await openApiSpecFromDialog(page, electronApp, firstPath);
    await openApiSpecFromDialog(page, electronApp, secondPath);

    await test.step('Click the first spec, then the second spec', async () => {
      await openApiSpecSidebarItem(page, FIRST_SPEC.name);
      await openApiSpecSidebarItem(page, SECOND_SPEC.name);
    });

    await test.step('Verify that both tabs are open and the second tab is active', async () => {
      await expect(locators.tabs.requestTab(FIRST_SPEC.file)).toBeVisible();
      await expect(locators.tabs.requestTab(SECOND_SPEC.file)).toBeVisible();
      await expect(locators.tabs.activeRequestTab()).toHaveText(SECOND_SPEC.file);
      await expect(locators.tabs.requestTab(FIRST_SPEC.file)).toHaveCount(1);
      await expect(locators.tabs.requestTab(SECOND_SPEC.file)).toHaveCount(1);
    });

    await test.step('Click the first spec in the sidebar again', async () => {
      await openApiSpecSidebarItem(page, FIRST_SPEC.name);
    });

    await test.step('Verify that the existing first tab becomes active without a duplicate', async () => {
      await expect(locators.tabs.activeRequestTab()).toHaveText(FIRST_SPEC.file);
      await expect(locators.tabs.requestTab(FIRST_SPEC.file)).toHaveCount(1);
      await expect(locators.tabs.requestTab(SECOND_SPEC.file)).toHaveCount(1);
    });
  });

  test('TC-7371: Verify each spec tab keeps its own editor state', { tag: '@sanity' }, async ({
    page,
    electronApp,
    createTmpDir
  }) => {
    const { specEditor } = buildApiSpecPanelLocators(page);
    const specsDir = await createTmpDir('api-spec-editor-state');
    const firstPath = path.join(specsDir, FIRST_SPEC.file);
    const secondPath = path.join(specsDir, SECOND_SPEC.file);
    fs.copyFileSync(fixture(FIRST_SPEC.file), firstPath);
    fs.copyFileSync(fixture(SECOND_SPEC.file), secondPath);

    await openApiSpecFromDialog(page, electronApp, firstPath);
    await openApiSpecFromDialog(page, electronApp, secondPath);

    await test.step('Type an unsaved edit on the first spec', async () => {
      await openApiSpecSidebarItem(page, FIRST_SPEC.name);
      await typeIntoApiSpecEditor(page, SPEC_A_MARKER);
    });

    await test.step('Verify that the first spec shows its edit', async () => {
      await expect(specEditor().locator('.CodeMirror-line').first()).toContainText(SPEC_A_MARKER.trim());
    });

    await test.step('Type a different unsaved edit on the second spec', async () => {
      await openApiSpecSidebarItem(page, SECOND_SPEC.name);
      await typeIntoApiSpecEditor(page, SPEC_B_MARKER);
    });

    await test.step('Verify that the second spec shows only its own edit', async () => {
      await expect(specEditor().locator('.CodeMirror-line').first()).toContainText(SPEC_B_MARKER.trim());
      await expect(specEditor().locator('.CodeMirror-line').first()).not.toContainText(SPEC_A_MARKER.trim());
    });

    await test.step('Switch back to the first spec', async () => {
      await openApiSpecSidebarItem(page, FIRST_SPEC.name);
    });

    await test.step('Verify that the first spec keeps its edit', async () => {
      await expect(specEditor().locator('.CodeMirror-line').first()).toContainText(SPEC_A_MARKER.trim());
      await expect(specEditor().locator('.CodeMirror-line').first()).not.toContainText(SPEC_B_MARKER.trim());
    });

    await test.step('Switch to the second spec', async () => {
      await openApiSpecSidebarItem(page, SECOND_SPEC.name);
    });

    await test.step('Verify that the second spec keeps its edit', async () => {
      await expect(specEditor().locator('.CodeMirror-line').first()).toContainText(SPEC_B_MARKER.trim());
      await expect(specEditor().locator('.CodeMirror-line').first()).not.toContainText(SPEC_A_MARKER.trim());
    });
  });

  test('writes unsaved spec edits to disk when the close-others prompt is answered with Save', async ({
    page,
    electronApp,
    createTmpDir
  }) => {
    const locators = buildCommonLocators(page);
    const { tabUnsavedMarker } = buildApiSpecPanelLocators(page);

    const tmpDir = await createTmpDir('api-spec-bulk-close');
    const specPath = path.join(tmpDir, EDITABLE_SPEC.file);
    fs.copyFileSync(fixture(EDITABLE_SPEC.file), specPath);

    await openApiSpecFromDialog(page, electronApp, specPath);
    await openApiSpecSidebarItem(page, EDITABLE_SPEC.name);
    await typeIntoApiSpecEditor(page, EDIT_MARKER);
    await expect(tabUnsavedMarker(EDITABLE_SPEC.file)).toHaveClass(/has-changes/);

    await createTransientRequest(page);
    await closeOtherTabsFrom(page, 'Untitled');

    await test.step('Answer the bulk-close prompt with Save', async () => {
      const modal = locators.unsavedChangesModal.root();
      await expect(modal).toBeVisible();
      await expect(modal).toContainText(`API Spec: ${EDITABLE_SPEC.name}`);
      await locators.unsavedChangesModal.button('Save').click();
    });

    await expect(locators.tabs.requestTab(EDITABLE_SPEC.file)).toHaveCount(0);
    await expect
      .poll(() => fs.readFileSync(specPath, 'utf8').startsWith(EDIT_MARKER))
      .toBe(true);
  });

  test('asks before throwing away unsaved spec edits when the tab is closed with a middle click', async ({
    page,
    electronApp,
    createTmpDir
  }) => {
    const locators = buildCommonLocators(page);
    const { unsavedChangesDialog, saveAndCloseButton } = buildApiSpecPanelLocators(page);

    const tmpDir = await createTmpDir('api-spec-middle-click');
    const specPath = path.join(tmpDir, EDITABLE_SPEC.file);
    fs.copyFileSync(fixture(EDITABLE_SPEC.file), specPath);

    await openApiSpecFromDialog(page, electronApp, specPath);
    await openApiSpecSidebarItem(page, EDITABLE_SPEC.name);
    await typeIntoApiSpecEditor(page, EDIT_MARKER);

    const specTab = locators.tabs.requestTab(EDITABLE_SPEC.file);
    await specTab.click({ button: 'middle' });

    await expect(unsavedChangesDialog()).toBeVisible();
    await expect(specTab).toBeVisible();

    await saveAndCloseButton().click();

    await expect(specTab).toHaveCount(0);
    await expect
      .poll(() => fs.readFileSync(specPath, 'utf8').startsWith(EDIT_MARKER))
      .toBe(true);
  });

  test('closes the tab when the spec is removed from the workspace', async ({
    page,
    electronApp,
    createTmpDir
  }) => {
    const locators = buildCommonLocators(page);
    const { sidebarItem } = buildApiSpecPanelLocators(page);

    const tmpDir = await createTmpDir('api-spec-remove');
    const specPath = path.join(tmpDir, EDITABLE_SPEC.file);
    fs.copyFileSync(fixture(EDITABLE_SPEC.file), specPath);

    await openApiSpecFromDialog(page, electronApp, specPath);
    await openApiSpecSidebarItem(page, EDITABLE_SPEC.name);
    await expect(locators.tabs.requestTab(EDITABLE_SPEC.file)).toBeVisible();

    await removeApiSpecFromWorkspace(page, EDITABLE_SPEC.name);

    await expect(sidebarItem(EDITABLE_SPEC.name)).toHaveCount(0);
    await expect(locators.tabs.requestTab(EDITABLE_SPEC.file)).toHaveCount(0);
    expect(fs.existsSync(specPath)).toBe(true);
  });
});

test.describe('API spec tabs beside a preloaded collection', () => {
  // Preloaded by init-user-data + fixtures/collections; do not closeAllCollections between tests.
  test.afterEach(async ({ pageWithUserData: page }) => {
    await removeAllApiSpecsFromWorkspace(page);
    await closeAllTabs(page);
  });

  test('TC-7369: Verify the spec tab shares the workspace overview tab group', { tag: '@sanity' }, async ({
    pageWithUserData: page,
    reuseOrLaunchElectronApp
  }, testInfo) => {
    const locators = buildCommonLocators(page);
    const electronApp = await reuseOrLaunchElectronApp({ testFile: testInfo.file });

    await openRequest(page, PRELOADED_COLLECTION, PRELOADED_REQUEST, { persist: true });

    await test.step('Open an API spec from the sidebar', async () => {
      await openApiSpecFromDialog(page, electronApp, fixture(SIMPLE_SPEC.file));
      await openApiSpecSidebarItem(page, SIMPLE_SPEC.name);
    });

    await test.step('Verify that the strip shows Overview and the spec, not the collection request', async () => {
      await expect(locators.tabs.tabByName('Overview')).toBeVisible();
      await expect(locators.tabs.requestTab(SIMPLE_SPEC.file)).toBeVisible();
      await expect(locators.tabs.activeRequestTab()).toHaveText(SIMPLE_SPEC.file);
      await expect(locators.tabs.requestTab(PRELOADED_REQUEST)).toHaveCount(0);
    });
  });

  test('TC-7372: Verify opening a spec leaves collection tabs intact', { tag: '@sanity' }, async ({
    pageWithUserData: page,
    reuseOrLaunchElectronApp
  }, testInfo) => {
    const locators = buildCommonLocators(page);
    const electronApp = await reuseOrLaunchElectronApp({ testFile: testInfo.file });

    await openRequest(page, PRELOADED_COLLECTION, PRELOADED_REQUEST, { persist: true });
    await openRequest(page, PRELOADED_COLLECTION, PRELOADED_REQUEST_B, { persist: true });
    await expect(locators.tabs.activeRequestTab()).toHaveText(`GET${PRELOADED_REQUEST_B}`);
    await expect(locators.request.urlLine()).toHaveText(PRELOADED_REQUEST_B_URL);

    await test.step('Click an API spec in the sidebar', async () => {
      await openApiSpecFromDialog(page, electronApp, fixture(SIMPLE_SPEC.file));
      await openApiSpecSidebarItem(page, SIMPLE_SPEC.name);
    });

    await test.step('Verify that the workspace shows the spec tab instead of the collection requests', async () => {
      await expect(locators.tabs.activeRequestTab()).toHaveText(SIMPLE_SPEC.file);
      await expect(locators.tabs.requestTab(PRELOADED_REQUEST)).toHaveCount(0);
      await expect(locators.tabs.requestTab(PRELOADED_REQUEST_B)).toHaveCount(0);
    });

    await test.step('Click the collection in the sidebar', async () => {
      await locators.sidebar.collection(PRELOADED_COLLECTION).click();
    });

    await test.step('Verify that the collection request tabs return with their content unchanged', async () => {
      await expect(locators.tabs.requestTab(PRELOADED_REQUEST)).toBeVisible();
      await expect(locators.tabs.requestTab(PRELOADED_REQUEST_B)).toBeVisible();
      await expect(locators.tabs.requestTab(SIMPLE_SPEC.file)).toHaveCount(0);

      // Collection click focuses the collection Overview tab, but the request tabs stay in the strip.
      await locators.tabs.tabByName(PRELOADED_REQUEST_B).click();
      await expect(locators.tabs.activeRequestTab()).toHaveText(`GET${PRELOADED_REQUEST_B}`);
      await expect(locators.request.urlLine()).toHaveText(PRELOADED_REQUEST_B_URL);
    });
  });
});

test.describe('API spec tabs come back after a restart', () => {
  test.setTimeout(90000);

  const openBothSpecs = async (page: Page, app: ElectronApplication, first: string, second: string) => {
    const { sidebarItem } = buildApiSpecPanelLocators(page);

    await openApiSpecFromDialog(page, app, first);
    await expect(sidebarItem(FIRST_SPEC.name)).toBeVisible();
    await openApiSpecFromDialog(page, app, second);
    await expect(sidebarItem(SECOND_SPEC.name)).toBeVisible();

    await openApiSpecSidebarItem(page, FIRST_SPEC.name);
    await openApiSpecSidebarItem(page, SECOND_SPEC.name);
  };

  test('reopens both spec tabs with the one the user was reading still in front', async ({
    launchElectronApp,
    createTmpDir
  }) => {
    const userDataPath = await createTmpDir('api-spec-restart');
    const specsDir = await createTmpDir('api-spec-restart-files');
    const firstPath = path.join(specsDir, FIRST_SPEC.file);
    const secondPath = path.join(specsDir, SECOND_SPEC.file);
    fs.copyFileSync(fixture(FIRST_SPEC.file), firstPath);
    fs.copyFileSync(fixture(SECOND_SPEC.file), secondPath);

    const app = await launchElectronApp({ userDataPath });
    const page = await waitForReadyPage(app);

    await openBothSpecs(page, app, firstPath, secondPath);
    await expect(buildCommonLocators(page).tabs.activeRequestTab()).toContainText(SECOND_SPEC.file);

    await waitForSnapshotApiSpecTabs(userDataPath, [firstPath, secondPath], { activePathname: secondPath });
    await closeElectronApp(app);

    const restarted = await launchElectronApp({ userDataPath });
    const restartedPage = await waitForReadyPage(restarted);
    const restartedLocators = buildCommonLocators(restartedPage);

    await expect(restartedLocators.tabs.requestTab(FIRST_SPEC.file)).toHaveCount(1, { timeout: 15000 });
    await expect(restartedLocators.tabs.requestTab(SECOND_SPEC.file)).toHaveCount(1);
    await expect(restartedLocators.tabs.activeRequestTab()).toContainText(SECOND_SPEC.file);

    const restartedPanel = buildApiSpecPanelLocators(restartedPage);
    await expect(restartedPanel.specEditor()).toHaveCount(1, { timeout: 15000 });
    await expandApiSpecsSection(restartedPage);
    await expect(restartedPanel.sidebarItems()).toHaveCount(2);
    await expect(restartedPanel.sidebarItem(FIRST_SPEC.name)).toBeVisible();
    await expect(restartedPanel.sidebarItem(SECOND_SPEC.name)).toBeVisible();

    await closeElectronApp(restarted);
  });

  test('leaves out the tab of a spec whose file was deleted while the app was closed', async ({
    launchElectronApp,
    createTmpDir
  }) => {
    const userDataPath = await createTmpDir('api-spec-restart-missing');
    const specsDir = await createTmpDir('api-spec-restart-missing-files');
    const firstPath = path.join(specsDir, FIRST_SPEC.file);
    const secondPath = path.join(specsDir, SECOND_SPEC.file);
    fs.copyFileSync(fixture(FIRST_SPEC.file), firstPath);
    fs.copyFileSync(fixture(SECOND_SPEC.file), secondPath);

    const app = await launchElectronApp({ userDataPath });
    const page = await waitForReadyPage(app);

    await openBothSpecs(page, app, firstPath, secondPath);

    await waitForSnapshotApiSpecTabs(userDataPath, [firstPath, secondPath]);
    await closeElectronApp(app);

    fs.rmSync(secondPath);

    const restarted = await launchElectronApp({ userDataPath });
    const restartedPage = await waitForReadyPage(restarted);
    const restartedLocators = buildCommonLocators(restartedPage);

    const restartedPanel = buildApiSpecPanelLocators(restartedPage);

    await expect(restartedLocators.tabs.requestTab(FIRST_SPEC.file)).toHaveCount(1, { timeout: 15000 });
    await expect(restartedLocators.tabs.requestTab(SECOND_SPEC.file)).toHaveCount(0);
    await expandApiSpecsSection(restartedPage);
    await expect(restartedPanel.sidebarItems()).toHaveCount(1, { timeout: 30000 });
    await expect(restartedPanel.sidebarItem(FIRST_SPEC.name)).toBeVisible();
    await expect(restartedPanel.sidebarItem(SECOND_SPEC.name)).toHaveCount(0);

    await closeElectronApp(restarted);
  });
});
