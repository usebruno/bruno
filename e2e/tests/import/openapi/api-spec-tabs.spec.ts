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
import {
  buildCommonLocators,
  createTransientRequest,
  closeAllTabs,
  fillRequestUrl,
  openRequest
} from '../../../pages';
import {
  openApiSpecFromDialog,
  openApiSpecSidebarItem,
  openCopiedApiSpecInEditor,
  createApiSpec,
<<<<<<< HEAD
  createApiSpecFromWorkspaceCollection,
  buildApiSpecPanelLocators,
=======
>>>>>>> 20d758f3c (Use buildCommonLocators for API spec tab e2e tests)
  typeIntoApiSpecEditor,
  getApiSpecEditorValue,
  pressSaveShortcut,
  clickApiSpecSaveIcon,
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
    const {
      openApi: { render },
      tabs
    } = buildCommonLocators(page);

    await openApiSpecFromDialog(page, electronApp, fixture(FIRST_SPEC.file));

    await expect(tabs.requestTab(FIRST_SPEC.file)).toBeVisible();
    await expect(tabs.activeRequestTab()).toContainText(FIRST_SPEC.file);
    await expect(render.sidebarItem(FIRST_SPEC.name)).toHaveClass(/active/);
  });

<<<<<<< HEAD
  test('TC-7381: Verify creating a spec opens the new file as a tab', { tag: '@sanity' }, async ({
    page,
    electronApp,
    createTmpDir
  }) => {
    const locators = buildCommonLocators(page);
    const { sidebarItem, specEditor } = buildApiSpecPanelLocators(page);
=======
  test('opens a newly created spec as a tab straight away', async ({ page, electronApp, createTmpDir }) => {
    const {
      openApi: { render },
      tabs
    } = buildCommonLocators(page);
>>>>>>> 20d758f3c (Use buildCommonLocators for API spec tab e2e tests)
    const specsDir = await createTmpDir('api-spec-create');

    await createApiSpec(page, electronApp, 'created-spec', specsDir);

<<<<<<< HEAD
    await test.step('Verify that the new blank spec opens as an active tab and appears in the sidebar', async () => {
      await expect(locators.tabs.requestTab('created-spec.yaml')).toBeVisible();
      await expect(locators.tabs.activeRequestTab()).toContainText('created-spec.yaml');
      await expect(specEditor()).toHaveCount(1);
      await expect(sidebarItem('created-spec')).toBeVisible();
    });
=======
    await expect(tabs.requestTab('created-spec.yaml')).toBeVisible();
    await expect(tabs.activeRequestTab()).toContainText('created-spec.yaml');
    await expect(render.specEditor()).toHaveCount(1);
    await expect(render.sidebarItem('created-spec')).toBeVisible();
>>>>>>> 20d758f3c (Use buildCommonLocators for API spec tab e2e tests)
  });

  test('focuses the tab it already opened when the same spec is picked again', async ({
    page,
    electronApp
  }) => {
    const { tabs } = buildCommonLocators(page);

    await openApiSpecFromDialog(page, electronApp, fixture(FIRST_SPEC.file));
    await expect(tabs.requestTab(FIRST_SPEC.file)).toHaveCount(1);

    await openApiSpecFromDialog(page, electronApp, fixture(FIRST_SPEC.file));

    await expect(tabs.requestTab(FIRST_SPEC.file)).toHaveCount(1);
    await expect(tabs.activeRequestTab()).toContainText(FIRST_SPEC.file);
  });

  test('opens two specs as two tabs the user can switch between, and closing one keeps the other and the sidebar entry', async ({
    page,
    electronApp,
    createTmpDir
  }) => {
    const {
      openApi: { render },
      tabs
    } = buildCommonLocators(page);

    const specsDir = await createTmpDir('api-spec-two-tabs');
    const firstPath = path.join(specsDir, FIRST_SPEC.file);
    const secondPath = path.join(specsDir, SECOND_SPEC.file);
    fs.copyFileSync(fixture(FIRST_SPEC.file), firstPath);
    fs.copyFileSync(fixture(SECOND_SPEC.file), secondPath);

    await openApiSpecFromDialog(page, electronApp, firstPath);
    await expect(render.sidebarItem(FIRST_SPEC.name)).toBeVisible();

    await openApiSpecFromDialog(page, electronApp, secondPath);
    await expect(render.sidebarItem(SECOND_SPEC.name)).toBeVisible();

    await openApiSpecSidebarItem(page, FIRST_SPEC.name);
    const firstTab = tabs.requestTab(FIRST_SPEC.file);
    await expect(firstTab).toBeVisible();

    await openApiSpecSidebarItem(page, SECOND_SPEC.name);
    const secondTab = tabs.requestTab(SECOND_SPEC.file);
    await expect(secondTab).toBeVisible();
    await expect(firstTab).toBeVisible();

    await expect(render.sidebarItem(SECOND_SPEC.name)).toHaveAttribute('data-selected', 'true');
    await expect(render.sidebarItem(FIRST_SPEC.name)).not.toHaveAttribute('data-selected', 'true');

    await firstTab.click();
    await expect(render.sidebarItem(FIRST_SPEC.name)).toHaveAttribute('data-selected', 'true');
    await expect(render.sidebarItem(SECOND_SPEC.name)).not.toHaveAttribute('data-selected', 'true');

    await closeApiSpecTab(page, FIRST_SPEC.file);

    await expect(firstTab).toHaveCount(0);
    await expect(secondTab).toBeVisible();
    await expect(render.sidebarItem(FIRST_SPEC.name)).toBeVisible();
  });

  test('TC-7385: Verify the save shortcut saves the focused spec tab the same as the save icon', { tag: '@sanity' }, async ({
    page,
    electronApp,
    createTmpDir
  }) => {
<<<<<<< HEAD
    const { openApi: { render }, tabs } = buildCommonLocators(page);
    const shortcutMarker = '# saved via shortcut\n';
    const iconMarker = '# saved via icon\n';
    const otherDraft = '# other spec draft\n';
=======
    const {
      openApi: { render },
      tabs
    } = buildCommonLocators(page);
>>>>>>> 20d758f3c (Use buildCommonLocators for API spec tab e2e tests)

    const tmpDir = await createTmpDir('api-spec-save-shortcut-and-icon');
    const focusedPath = await openCopiedApiSpecInEditor(page, electronApp, {
      sourcePath: fixture(EDITABLE_SPEC.file),
      destDir: tmpDir,
      fileName: EDITABLE_SPEC.file,
      sidebarName: EDITABLE_SPEC.name
    });
    const otherPath = await openCopiedApiSpecInEditor(page, electronApp, {
      sourcePath: fixture(FIRST_SPEC.file),
      destDir: tmpDir,
      fileName: FIRST_SPEC.file,
      sidebarName: FIRST_SPEC.name
    });
    const otherOriginal = fs.readFileSync(otherPath, 'utf8');

    await typeIntoApiSpecEditor(page, otherDraft);
    await tabs.activeTabDirty().waitFor();

    await openApiSpecSidebarItem(page, EDITABLE_SPEC.name);
<<<<<<< HEAD
    await typeIntoApiSpecEditor(page, shortcutMarker);
    await tabs.activeTabDirty().waitFor();

    await pressSaveShortcut(page);

    await test.step('Verify that the shortcut saves only the focused spec', async () => {
      await expect(render.tabUnsavedMarker(EDITABLE_SPEC.file)).not.toHaveClass(/has-changes/);
      await expect(render.tabUnsavedMarker(FIRST_SPEC.file)).toHaveClass(/has-changes/);
      await expect.poll(() => fs.readFileSync(focusedPath, 'utf8').startsWith(shortcutMarker)).toBe(true);
      await expect.poll(() => fs.readFileSync(otherPath, 'utf8')).toBe(otherOriginal);
      await expect(tabs.activeRequestTab()).toContainText(EDITABLE_SPEC.file);
    });

    await typeIntoApiSpecEditor(page, iconMarker);
    await tabs.activeTabDirty().waitFor();

    await clickApiSpecSaveIcon(page);

    await test.step('Verify that the save icon saves only the focused spec', async () => {
      await expect(render.tabUnsavedMarker(EDITABLE_SPEC.file)).not.toHaveClass(/has-changes/);
      await expect(render.tabUnsavedMarker(FIRST_SPEC.file)).toHaveClass(/has-changes/);
      await expect.poll(() => fs.readFileSync(focusedPath, 'utf8').startsWith(iconMarker)).toBe(true);
      await expect.poll(() => fs.readFileSync(otherPath, 'utf8')).toBe(otherOriginal);
    });
  });

  test('TC-7384: Verify an unsaved spec tab shows the same draft indicator as other tabs', { tag: '@sanity' }, async ({
=======
    await expect(tabs.requestTab(EDITABLE_SPEC.file)).toBeVisible();
    await expect(render.specEditor()).toHaveCount(1);

    await test.step('Edit the spec in the tab and save', async () => {
      await typeIntoApiSpecEditor(page, EDIT_MARKER);
      await expect(render.tabUnsavedMarker(EDITABLE_SPEC.file)).toHaveClass(/has-changes/);
      await pressSaveShortcut(page);
    });

    await test.step('Verify that the edit is written to the spec file and the tab is clean', async () => {
      await expect(render.tabUnsavedMarker(EDITABLE_SPEC.file)).not.toHaveClass(/has-changes/);
      await expect.poll(() => fs.readFileSync(specPath, 'utf8').startsWith(EDIT_MARKER)).toBe(true);
      await expect(render.sidebarItem(EDITABLE_SPEC.name)).toBeVisible();
    });
  });

  test('TC-7368: Verify sidebar spec opens as a workspace tab named with the file name', { tag: '@sanity' }, async ({
    page,
    electronApp
  }) => {
    const {
      openApi: { render },
      tabs
    } = buildCommonLocators(page);

    await test.step('Add the API spec to the sidebar and close the tab it opens', async () => {
      await openApiSpecFromDialog(page, electronApp, fixture(SIMPLE_SPEC.file));
      await closeApiSpecTab(page, SIMPLE_SPEC.file);
    });

    await test.step('Click the API spec in the sidebar', async () => {
      await openApiSpecSidebarItem(page, SIMPLE_SPEC.name);
    });

    await test.step('Verify that the tab opens with the file name', async () => {
      await expect(tabs.requestTab(SIMPLE_SPEC.file)).toBeVisible();
      await expect(tabs.activeRequestTab()).toHaveText(SIMPLE_SPEC.file);
      await expect(tabs.scrollContainer()).toBeVisible();
      await expect(render.specTabContent()).toBeVisible();
    });
  });

  test('TC-7370: Verify a second spec opens beside the first instead of replacing it', { tag: '@sanity' }, async ({
>>>>>>> 20d758f3c (Use buildCommonLocators for API spec tab e2e tests)
    page,
    electronApp,
    createTmpDir
  }) => {
<<<<<<< HEAD
    const { openApi: { render }, tabs } = buildCommonLocators(page);
=======
    const { tabs } = buildCommonLocators(page);
    const specsDir = await createTmpDir('api-spec-beside');
    const firstPath = path.join(specsDir, FIRST_SPEC.file);
    const secondPath = path.join(specsDir, SECOND_SPEC.file);
    fs.copyFileSync(fixture(FIRST_SPEC.file), firstPath);
    fs.copyFileSync(fixture(SECOND_SPEC.file), secondPath);
>>>>>>> 20d758f3c (Use buildCommonLocators for API spec tab e2e tests)

    const tmpDir = await createTmpDir('api-spec-draft-indicator');
    await openCopiedApiSpecInEditor(page, electronApp, {
      sourcePath: fixture(EDITABLE_SPEC.file),
      destDir: tmpDir,
      fileName: EDITABLE_SPEC.file,
      sidebarName: EDITABLE_SPEC.name
    });

<<<<<<< HEAD
    await createTransientRequest(page);
    await fillRequestUrl(page, 'https://example.com/draft-check');

    await openApiSpecSidebarItem(page, EDITABLE_SPEC.name);
    await typeIntoApiSpecEditor(page, EDIT_MARKER);

    await test.step('Verify that the spec and request tabs share the same draft indicator', async () => {
      await expect(render.tabUnsavedMarker(EDITABLE_SPEC.file)).toHaveClass(/has-changes/);
      await expect(tabs.requestTabDraftIndicator(EDITABLE_SPEC.file)).toBeVisible();
      await expect(tabs.requestTabDraftIndicator('Untitled')).toBeVisible();
=======
    await test.step('Verify that both tabs are open and the second tab is active', async () => {
      await expect(tabs.requestTab(FIRST_SPEC.file)).toBeVisible();
      await expect(tabs.requestTab(SECOND_SPEC.file)).toBeVisible();
      await expect(tabs.activeRequestTab()).toHaveText(SECOND_SPEC.file);
      await expect(tabs.requestTab(FIRST_SPEC.file)).toHaveCount(1);
      await expect(tabs.requestTab(SECOND_SPEC.file)).toHaveCount(1);
>>>>>>> 20d758f3c (Use buildCommonLocators for API spec tab e2e tests)
    });

    await pressSaveShortcut(page);

<<<<<<< HEAD
    await test.step('Verify that saving the spec clears only its draft indicator', async () => {
      await expect(render.tabUnsavedMarker(EDITABLE_SPEC.file)).not.toHaveClass(/has-changes/);
      await expect(tabs.requestTabDraftIndicator('Untitled')).toBeVisible();
=======
    await test.step('Verify that the existing first tab becomes active without a duplicate', async () => {
      await expect(tabs.activeRequestTab()).toHaveText(FIRST_SPEC.file);
      await expect(tabs.requestTab(FIRST_SPEC.file)).toHaveCount(1);
      await expect(tabs.requestTab(SECOND_SPEC.file)).toHaveCount(1);
>>>>>>> 20d758f3c (Use buildCommonLocators for API spec tab e2e tests)
    });
  });

  test('TC-7374: Verify an unsaved spec tab uses the same close confirmation as other tabs', { tag: '@sanity' }, async ({
    page,
    electronApp,
    createTmpDir
  }) => {
<<<<<<< HEAD
    const { openApi: { render }, tabs, unsavedChangesModal } = buildCommonLocators(page);
=======
    const {
      openApi: { render }
    } = buildCommonLocators(page);
    const specsDir = await createTmpDir('api-spec-editor-state');
    const firstPath = path.join(specsDir, FIRST_SPEC.file);
    const secondPath = path.join(specsDir, SECOND_SPEC.file);
    fs.copyFileSync(fixture(FIRST_SPEC.file), firstPath);
    fs.copyFileSync(fixture(SECOND_SPEC.file), secondPath);
>>>>>>> 20d758f3c (Use buildCommonLocators for API spec tab e2e tests)

    const tmpDir = await createTmpDir('api-spec-close-confirm');
    const specPath = await openCopiedApiSpecInEditor(page, electronApp, {
      sourcePath: fixture(EDITABLE_SPEC.file),
      destDir: tmpDir,
      fileName: EDITABLE_SPEC.file,
      sidebarName: EDITABLE_SPEC.name
    });
    const originalContents = fs.readFileSync(specPath, 'utf8');

<<<<<<< HEAD
    await createTransientRequest(page);
    await fillRequestUrl(page, 'https://example.com/close-check');
    await tabs.requestTabDraftIndicator('Untitled').waitFor();

    await openApiSpecSidebarItem(page, EDITABLE_SPEC.name);
    await typeIntoApiSpecEditor(page, EDIT_MARKER);
    await tabs.activeTabDirty().waitFor();

    await tabs.requestTab('Untitled').hover();
    await tabs.closeTab('Untitled').click();

    await test.step('Verify that the request close dialog shows Don\'t Save, Cancel and Save', async () => {
      await expect(unsavedChangesModal.root()).toBeVisible();
      await expect(unsavedChangesModal.button('Don\'t Save')).toBeVisible();
      await expect(unsavedChangesModal.button('Cancel')).toBeVisible();
      await expect(unsavedChangesModal.button('Save')).toBeVisible();
=======
    const editorFirstLine = render.specEditorFirstLine();

    await test.step('Type an unsaved edit on the first spec', async () => {
      await openApiSpecSidebarItem(page, FIRST_SPEC.name);
      await typeIntoApiSpecEditor(page, SPEC_A_MARKER);
>>>>>>> f91a0cc28 (addressed coderabbit comments)
    });

<<<<<<< HEAD
    await unsavedChangesModal.button('Cancel').click();
    await unsavedChangesModal.root().waitFor({ state: 'hidden' });

    await closeApiSpecTab(page, EDITABLE_SPEC.file);

    await test.step('Verify that the spec close dialog offers the same actions', async () => {
      await expect(render.unsavedChangesDialog()).toBeVisible();
      await expect(render.dontSaveButton()).toBeVisible();
      await expect(render.cancelButton()).toBeVisible();
      await expect(render.saveAndCloseButton()).toBeVisible();
      await expect(tabs.requestTab(EDITABLE_SPEC.file)).toBeVisible();
=======
    await test.step('Verify that the first spec shows its edit', async () => {
<<<<<<< HEAD
      await expect(render.specEditor().locator('.CodeMirror-line').first()).toContainText(SPEC_A_MARKER.trim());
>>>>>>> 20d758f3c (Use buildCommonLocators for API spec tab e2e tests)
=======
      await expect(editorFirstLine).toContainText(SPEC_A_MARKER.trim());
>>>>>>> f91a0cc28 (addressed coderabbit comments)
    });

    await render.cancelButton().click();

    await test.step('Verify that Cancel keeps the tab open with the draft', async () => {
      await expect(render.unsavedChangesDialog()).toHaveCount(0);
      await expect(tabs.requestTab(EDITABLE_SPEC.file)).toBeVisible();
      await expect(render.tabUnsavedMarker(EDITABLE_SPEC.file)).toHaveClass(/has-changes/);
    });

<<<<<<< HEAD
    await closeApiSpecTab(page, EDITABLE_SPEC.file);
    await render.unsavedChangesDialog().waitFor({ state: 'visible' });
    await render.dontSaveButton().click();

    await test.step('Verify that discarding closes the tab without writing the file', async () => {
      await expect(tabs.requestTab(EDITABLE_SPEC.file)).toHaveCount(0);
      expect(fs.readFileSync(specPath, 'utf8')).toBe(originalContents);
=======
    await test.step('Verify that the second spec shows only its own edit', async () => {
      await expect(editorFirstLine).toContainText(SPEC_B_MARKER.trim());
      await expect.poll(() => getApiSpecEditorValue(page)).not.toContain(SPEC_A_MARKER.trim());
    });

    await test.step('Switch back to the first spec', async () => {
      await openApiSpecSidebarItem(page, FIRST_SPEC.name);
    });

    await test.step('Verify that the first spec keeps its edit', async () => {
      await expect(editorFirstLine).toContainText(SPEC_A_MARKER.trim());
      await expect.poll(() => getApiSpecEditorValue(page)).not.toContain(SPEC_B_MARKER.trim());
    });

    await test.step('Switch to the second spec', async () => {
      await openApiSpecSidebarItem(page, SECOND_SPEC.name);
    });

    await test.step('Verify that the second spec keeps its edit', async () => {
<<<<<<< HEAD
      await expect(render.specEditor().locator('.CodeMirror-line').first()).toContainText(SPEC_B_MARKER.trim());
      await expect(render.specEditor().locator('.CodeMirror-line').first()).not.toContainText(SPEC_A_MARKER.trim());
>>>>>>> 20d758f3c (Use buildCommonLocators for API spec tab e2e tests)
=======
      await expect(editorFirstLine).toContainText(SPEC_B_MARKER.trim());
      await expect.poll(() => getApiSpecEditorValue(page)).not.toContain(SPEC_A_MARKER.trim());
>>>>>>> f91a0cc28 (addressed coderabbit comments)
    });
  });

  test('writes unsaved spec edits to disk when the close-others prompt is answered with Save', async ({
    page,
    electronApp,
    createTmpDir
  }) => {
    const {
      openApi: { render },
      tabs,
      unsavedChangesModal
    } = buildCommonLocators(page);

    const tmpDir = await createTmpDir('api-spec-bulk-close');
    const specPath = path.join(tmpDir, EDITABLE_SPEC.file);
    fs.copyFileSync(fixture(EDITABLE_SPEC.file), specPath);

    await openApiSpecFromDialog(page, electronApp, specPath);
    await openApiSpecSidebarItem(page, EDITABLE_SPEC.name);
    await typeIntoApiSpecEditor(page, EDIT_MARKER);
    await expect(render.tabUnsavedMarker(EDITABLE_SPEC.file)).toHaveClass(/has-changes/);

    await createTransientRequest(page);
    await closeOtherTabsFrom(page, 'Untitled');

    await test.step('Answer the bulk-close prompt with Save', async () => {
      const modal = unsavedChangesModal.root();
      await expect(modal).toBeVisible();
      await expect(modal).toContainText(`API Spec: ${EDITABLE_SPEC.name}`);
      await unsavedChangesModal.button('Save').click();
    });

    await expect(tabs.requestTab(EDITABLE_SPEC.file)).toHaveCount(0);
    await expect
      .poll(() => fs.readFileSync(specPath, 'utf8').startsWith(EDIT_MARKER))
      .toBe(true);
  });

  test('asks before throwing away unsaved spec edits when the tab is closed with a middle click', async ({
    page,
    electronApp,
    createTmpDir
  }) => {
    const {
      openApi: { render },
      tabs
    } = buildCommonLocators(page);

    const tmpDir = await createTmpDir('api-spec-middle-click');
    const specPath = path.join(tmpDir, EDITABLE_SPEC.file);
    fs.copyFileSync(fixture(EDITABLE_SPEC.file), specPath);

    await openApiSpecFromDialog(page, electronApp, specPath);
    await openApiSpecSidebarItem(page, EDITABLE_SPEC.name);
    await typeIntoApiSpecEditor(page, EDIT_MARKER);

    const specTab = tabs.requestTab(EDITABLE_SPEC.file);
    await specTab.click({ button: 'middle' });

    await expect(render.unsavedChangesDialog()).toBeVisible();
    await expect(specTab).toBeVisible();

    await render.saveAndCloseButton().click();

    await expect(specTab).toHaveCount(0);
    await expect
      .poll(() => fs.readFileSync(specPath, 'utf8').startsWith(EDIT_MARKER))
      .toBe(true);
  });

  test('TC-7376: Verify removing a spec from the sidebar closes its tab', { tag: '@sanity' }, async ({
    page,
    electronApp,
    createTmpDir
  }) => {
    const {
      openApi: { render },
      tabs
    } = buildCommonLocators(page);

    const tmpDir = await createTmpDir('api-spec-remove');
    const specPath = path.join(tmpDir, EDITABLE_SPEC.file);
    fs.copyFileSync(fixture(EDITABLE_SPEC.file), specPath);

    await openApiSpecFromDialog(page, electronApp, specPath);
    await openApiSpecSidebarItem(page, EDITABLE_SPEC.name);
<<<<<<< HEAD

    await test.step('Ensure that the spec tab is open before remove', async () => {
      await expect(locators.tabs.requestTab(EDITABLE_SPEC.file)).toBeVisible();
    });

    await removeApiSpecFromWorkspace(page, EDITABLE_SPEC.name);

    await test.step('Verify that the sidebar entry and tab are gone, but the file remains on disk', async () => {
      await expect(sidebarItem(EDITABLE_SPEC.name)).toHaveCount(0);
      await expect(locators.tabs.requestTab(EDITABLE_SPEC.file)).toHaveCount(0);
      expect(fs.existsSync(specPath)).toBe(true);
    });
  });

  test('TC-7375: Verify closing a spec tab leaves the spec in the sidebar', { tag: '@sanity' }, async ({
    page,
    electronApp,
    createTmpDir
  }) => {
    const { openApi: { render }, tabs } = buildCommonLocators(page);

    const tmpDir = await createTmpDir('api-spec-close-reopen');
    const specPath = path.join(tmpDir, FIRST_SPEC.file);

    fs.copyFileSync(fixture(FIRST_SPEC.file), specPath);

    await openApiSpecFromDialog(page, electronApp, specPath);
    await openApiSpecSidebarItem(page, FIRST_SPEC.name);

    await test.step('Ensure that the spec tab is open', async () => {
      await expect(tabs.requestTab(FIRST_SPEC.file)).toBeVisible();
    });

    await closeApiSpecTab(page, FIRST_SPEC.file);

    await test.step('Verify that the tab is gone but the sidebar still lists the spec', async () => {
      await expect(tabs.requestTab(FIRST_SPEC.file)).toHaveCount(0);
      await expect(render.sidebarItem(FIRST_SPEC.name)).toBeVisible();
    });

    await openApiSpecSidebarItem(page, FIRST_SPEC.name);

    await test.step('Verify clicking the sidebar opens the tab again', async () => {
      await expect(tabs.requestTab(FIRST_SPEC.file)).toBeVisible();
      await expect(tabs.activeRequestTab()).toContainText(FIRST_SPEC.file);
    });
  });

  test('TC-7380: Verify the sidebar highlights only the spec of the active tab', { tag: '@sanity' }, async ({
    page,
    electronApp,
    createTmpDir
  }) => {
    const { openApi: { render }, tabs, titleBar } = buildCommonLocators(page);

    const specsDir = await createTmpDir('api-spec-active-highlight');
    const firstPath = path.join(specsDir, FIRST_SPEC.file);
    const secondPath = path.join(specsDir, SECOND_SPEC.file);

    fs.copyFileSync(fixture(FIRST_SPEC.file), firstPath);
    fs.copyFileSync(fixture(SECOND_SPEC.file), secondPath);

    await openApiSpecFromDialog(page, electronApp, firstPath);
    await openApiSpecFromDialog(page, electronApp, secondPath);

    await openApiSpecSidebarItem(page, FIRST_SPEC.name);

    await test.step('Verify only the first spec row is highlighted', async () => {
      await expect(tabs.requestTab(FIRST_SPEC.file)).toBeVisible();
      await expect(render.sidebarItem(FIRST_SPEC.name)).toHaveAttribute('data-selected', 'true');
      await expect(render.sidebarItem(SECOND_SPEC.name)).not.toHaveAttribute('data-selected', 'true');
    });

    await openApiSpecSidebarItem(page, SECOND_SPEC.name);

    await test.step('Verify highlight moves to the second spec only', async () => {
      await expect(tabs.requestTab(SECOND_SPEC.file)).toBeVisible();
      await expect(render.sidebarItem(SECOND_SPEC.name)).toHaveAttribute('data-selected', 'true');
      await expect(render.sidebarItem(FIRST_SPEC.name)).not.toHaveAttribute('data-selected', 'true');
    });

    await test.step('Focus the workspace overview', async () => {
      await titleBar.homeButton().click();
    });

    await test.step('Verify no spec row stays highlighted', async () => {
      await expect(render.sidebarItem(FIRST_SPEC.name)).not.toHaveAttribute('data-selected', 'true');
      await expect(render.sidebarItem(SECOND_SPEC.name)).not.toHaveAttribute('data-selected', 'true');
    });
  });
});

test.describe('Create API spec from a Bruno collection opens as a tab', () => {
  test.afterEach(async ({ pageWithUserData: page }) => {
    await removeAllApiSpecsFromWorkspace(page);
    await closeAllTabs(page);
  });

  test('TC-7382: Verify creating an API spec from a Bruno collection opens it as a tab', { tag: '@sanity' }, async ({
    pageWithUserData: page
  }) => {
    const { openApi: { render }, sidebar, tabs } = buildCommonLocators(page);
    const collectionName = 'export-collection-to-spec';
    const specName = 'from-collection-spec';

    await sidebar.collection(collectionName).waitFor({ state: 'visible' });

    await createApiSpecFromWorkspaceCollection(page, {
      name: specName,
      collectionName
    });

    await test.step('Verify the new spec opens as an active tab and appears in the sidebar', async () => {
      await expect(tabs.requestTab(`${specName}.yaml`)).toBeVisible();
      await expect(tabs.activeRequestTab()).toContainText(`${specName}.yaml`);
      await expect(render.sidebarItem(specName)).toBeVisible();
    });
=======
    await expect(tabs.requestTab(EDITABLE_SPEC.file)).toBeVisible();

    await removeApiSpecFromWorkspace(page, EDITABLE_SPEC.name);

    await expect(render.sidebarItem(EDITABLE_SPEC.name)).toHaveCount(0);
    await expect(tabs.requestTab(EDITABLE_SPEC.file)).toHaveCount(0);
    expect(fs.existsSync(specPath)).toBe(true);
>>>>>>> 20d758f3c (Use buildCommonLocators for API spec tab e2e tests)
  });
});

test.describe('API spec tabs beside a preloaded collection', () => {
  test.afterEach(async ({ pageWithUserData: page }) => {
    await removeAllApiSpecsFromWorkspace(page);
    await closeAllTabs(page);
  });

  test('TC-7369: Verify the spec tab shares the workspace overview tab group', { tag: '@sanity' }, async ({
    pageWithUserData: page,
    reuseOrLaunchElectronApp
  }, testInfo) => {
    const { tabs } = buildCommonLocators(page);
    const electronApp = await reuseOrLaunchElectronApp({ testFile: testInfo.file });

    await openRequest(page, PRELOADED_COLLECTION, PRELOADED_REQUEST, { persist: true });

    await test.step('Open an API spec from the sidebar', async () => {
      await openApiSpecFromDialog(page, electronApp, fixture(SIMPLE_SPEC.file));
      await openApiSpecSidebarItem(page, SIMPLE_SPEC.name);
    });

    await test.step('Verify that the strip shows Overview and the spec, not the collection request', async () => {
      await expect(tabs.tabByName('Overview')).toBeVisible();
      await expect(tabs.requestTab(SIMPLE_SPEC.file)).toBeVisible();
      await expect(tabs.activeRequestTab()).toHaveText(SIMPLE_SPEC.file);
      await expect(tabs.requestTab(PRELOADED_REQUEST)).toHaveCount(0);
    });
  });

  test('TC-7372: Verify opening a spec leaves collection tabs intact', { tag: '@sanity' }, async ({
    pageWithUserData: page,
    reuseOrLaunchElectronApp
  }, testInfo) => {
    const { tabs, request, sidebar } = buildCommonLocators(page);
    const electronApp = await reuseOrLaunchElectronApp({ testFile: testInfo.file });

    await openRequest(page, PRELOADED_COLLECTION, PRELOADED_REQUEST, { persist: true });
    await openRequest(page, PRELOADED_COLLECTION, PRELOADED_REQUEST_B, { persist: true });
    await expect(tabs.activeRequestTab()).toHaveText(`GET${PRELOADED_REQUEST_B}`);
    await expect(request.urlLine()).toHaveText(PRELOADED_REQUEST_B_URL);

    await test.step('Click an API spec in the sidebar', async () => {
      await openApiSpecFromDialog(page, electronApp, fixture(SIMPLE_SPEC.file));
      await openApiSpecSidebarItem(page, SIMPLE_SPEC.name);
    });

    await test.step('Verify that the workspace shows the spec tab instead of the collection requests', async () => {
      await expect(tabs.activeRequestTab()).toHaveText(SIMPLE_SPEC.file);
      await expect(tabs.requestTab(PRELOADED_REQUEST)).toHaveCount(0);
      await expect(tabs.requestTab(PRELOADED_REQUEST_B)).toHaveCount(0);
    });

    await test.step('Click the collection in the sidebar', async () => {
      await sidebar.collection(PRELOADED_COLLECTION).click();
    });

    await test.step('Verify that the collection request tabs return with their content unchanged', async () => {
      await expect(tabs.requestTab(PRELOADED_REQUEST)).toBeVisible();
      await expect(tabs.requestTab(PRELOADED_REQUEST_B)).toBeVisible();
      await expect(tabs.requestTab(SIMPLE_SPEC.file)).toHaveCount(0);

      await tabs.tabByName(PRELOADED_REQUEST_B).click();
      await expect(tabs.activeRequestTab()).toHaveText(`GET${PRELOADED_REQUEST_B}`);
      await expect(request.urlLine()).toHaveText(PRELOADED_REQUEST_B_URL);
    });
  });
});

test.describe('API spec tabs come back after a restart', () => {
  test.setTimeout(90000);

  const openBothSpecs = async (page: Page, app: ElectronApplication, first: string, second: string) => {
    const {
      openApi: { render }
    } = buildCommonLocators(page);

    await openApiSpecFromDialog(page, app, first);
    await expect(render.sidebarItem(FIRST_SPEC.name)).toBeVisible();
    await openApiSpecFromDialog(page, app, second);
    await expect(render.sidebarItem(SECOND_SPEC.name)).toBeVisible();

    await openApiSpecSidebarItem(page, FIRST_SPEC.name);
    await openApiSpecSidebarItem(page, SECOND_SPEC.name);
  };

  test('TC-7377: Verify spec tabs restore after restart with the same tab active', { tag: '@sanity' }, async ({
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
    const {
      openApi: { render },
      tabs
    } = buildCommonLocators(restartedPage);

    await expect(tabs.requestTab(FIRST_SPEC.file)).toHaveCount(1, { timeout: 15000 });
    await expect(tabs.requestTab(SECOND_SPEC.file)).toHaveCount(1);
    await expect(tabs.activeRequestTab()).toContainText(SECOND_SPEC.file);

    await expect(render.specEditor()).toHaveCount(1, { timeout: 15000 });
    await expandApiSpecsSection(restartedPage);
    await expect(render.sidebarItems()).toHaveCount(2);
    await expect(render.sidebarItem(FIRST_SPEC.name)).toBeVisible();
    await expect(render.sidebarItem(SECOND_SPEC.name)).toBeVisible();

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
    const {
      openApi: { render },
      tabs
    } = buildCommonLocators(restartedPage);

    await expect(tabs.requestTab(FIRST_SPEC.file)).toHaveCount(1, { timeout: 15000 });
    await expect(tabs.requestTab(SECOND_SPEC.file)).toHaveCount(0);
    await expandApiSpecsSection(restartedPage);
    await expect(render.sidebarItems()).toHaveCount(1, { timeout: 30000 });
    await expect(render.sidebarItem(FIRST_SPEC.name)).toBeVisible();
    await expect(render.sidebarItem(SECOND_SPEC.name)).toHaveCount(0);

    await closeElectronApp(restarted);
  });
});
