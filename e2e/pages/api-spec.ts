import {
  test,
  expect,
  Locator,
  Page,
  ElectronApplication
} from '../playwright';
import * as fs from 'fs';
import * as path from 'path';
import { stubOpenDirectoryDialog } from '../utils/stubs';

const apiSpecsSection = (page: Page) =>
  page.locator('.sidebar-section').filter({ has: page.locator('.section-title', { hasText: 'API Specs' }) });

export const buildApiSpecPanelLocators = (page: Page) => ({
  addMenuButton: () => page.getByTestId('api-specs-header-add-menu'),
  openApiSpecMenuItem: () => page.getByTestId('api-specs-header-add-menu-open-api-spec'),
  section: () => apiSpecsSection(page),
  sectionContent: () => apiSpecsSection(page).locator('.section-content'),
  sidebarItems: () => page.locator('.api-spec-item'),
  sidebarItem: (name: string) => page.locator('.api-spec-item').filter({ hasText: name }),
  specEditor: () => page.locator('.api-spec-left-pane .CodeMirror'),
  specEditorFirstLine: () => page.locator('.api-spec-left-pane .CodeMirror .CodeMirror-line').first(),
  specTabContent: () => page.getByTestId('api-spec-tab'),
  specTab: (tabLabel: string) => page.locator('.request-tab').filter({ hasText: tabLabel }),
  tabUnsavedMarker: (tabLabel: string) =>
    page.locator('.request-tab').filter({ hasText: tabLabel }).locator('.close-gradient'),
  unsavedChangesDialog: () => page.locator('.bruno-modal').filter({ hasText: 'unsaved changes in the API spec' }),
  saveIcon: () => page.getByTestId('api-spec-save-icon'),
  saveAndCloseButton: () => page.getByTestId('api-spec-save'),
  dontSaveButton: () => page.getByTestId('api-spec-discard'),
  cancelButton: () => page.getByTestId('api-spec-cancel'),
  sidebarRows: () => page.getByTestId('sidebar-api-spec-row'),
  sidebarRow: (name: string | RegExp) => page.getByTestId('sidebar-api-spec-row').filter({ hasText: name }),
  sidebarRowActions: (name: string | RegExp) => page.getByTestId('sidebar-api-spec-row').filter({ hasText: name }).getByTestId('api-spec-actions'),
  createApiSpecMenuItem: () => page.getByTestId('api-specs-header-add-menu-create-api-spec'),
  createApiSpecModal: () => page.locator('.bruno-modal').filter({ hasText: 'Create API Spec' }),
  createApiSpecCollectionLocation: () => page.getByTestId('api-spec-collection-location'),
  workspaceCollectionDropdown: () => page.getByTestId('api-spec-collection-trigger'),
  workspaceCollectionMenuItem: (collectionName: string) =>
    page.locator('.tippy-box').getByRole('menuitem', { name: collectionName, exact: true }),
  createApiSpecName: () => page.getByTestId('api-spec-name-input'),
  createApiSpecLocation: () => page.locator('.bruno-modal').filter({ hasText: 'Create API Spec' }).getByTestId('api-spec-location'),
  swaggerOperation: (specPath: string) =>
    page.locator('.opblock').filter({ has: page.locator(`.opblock-summary-path[data-path="${specPath}"]`) }),
  swaggerOperationSummary: (operation: Locator) => operation.locator('.opblock-summary'),
  swaggerTryItOut: (operation: Locator) => operation.locator('.try-out__btn'),
  swaggerPathParamInput: (operation: Locator, name: string) =>
    operation.locator(`tr[data-param-name="${name}"][data-param-in="path"] input`)
});

export const buildApiSpecRowMenuLocators = (page: Page) => {
  const openMenu = () => page.getByTestId('api-spec-actions-dropdown');

  return {
    menuItems: () => openMenu().getByRole('menuitem'),
    menuEntries: () => openMenu().locator('[role="menuitem"], [role="separator"]').evaluateAll((entries) =>
      entries.map((entry) => (entry.getAttribute('role') === 'separator' ? 'divider' : entry.getAttribute('data-item-id')))
    ),
    menuItem: (id: string) => openMenu().getByTestId(`api-spec-actions-${id}`),
    removeModal: () => page.getByTestId('remove-api-spec-modal'),
    removeSubmit: () => page.getByTestId('remove-api-spec-modal-submit-btn'),
    removeCancel: () => page.getByTestId('remove-api-spec-modal').getByRole('button', { name: 'Cancel', exact: true }),
    deleteModal: () => page.getByTestId('delete-api-spec-modal'),
    deleteSubmit: () => page.getByTestId('delete-api-spec-modal-submit-btn'),
    deleteCancel: () => page.getByTestId('delete-api-spec-modal').getByRole('button', { name: 'Cancel', exact: true }),
    connectedCollectionsWarning: () => page.getByTestId('api-spec-connected-collections-warning'),
    renameModal: () => page.getByTestId('rename-api-spec-modal'),
    renameInput: () => page.getByTestId('rename-api-spec-name'),
    renameSubmit: () => page.getByTestId('rename-api-spec-modal-submit-btn'),
    cloneModal: () => page.getByTestId('clone-api-spec-modal'),
    cloneNameInput: () => page.getByTestId('clone-api-spec-name'),
    cloneNameError: () => page.getByTestId('clone-api-spec-name-error'),
    cloneLocationInput: () => page.getByTestId('clone-api-spec-modal').getByTestId('api-spec-location'),
    cloneBrowse: () => page.getByTestId('clone-api-spec-modal').getByText('Browse', { exact: true }),
    cloneRelativeRefsWarning: () => page.getByTestId('clone-api-spec-modal').getByTestId('api-spec-relative-refs-warning'),
    cloneSubmit: () => page.getByTestId('clone-api-spec-modal-submit-btn')
  };
};

export const expandApiSpecsSection = async (page: Page): Promise<void> => {
  await test.step('Open the API Specs sidebar section', async () => {
    const { section, sectionContent } = buildApiSpecPanelLocators(page);
    const header = section().locator('.section-header');
    await header.waitFor();

    if ((await sectionContent().count()) === 0) {
      await header.click();
    }
    await expect(sectionContent()).toHaveCount(1);
  });
};

export const openApiSpecFromDialog = async (
  page: Page,
  electronApp: ElectronApplication,
  filePath: string
): Promise<void> => {
  await test.step(`Open API spec from path: ${filePath}`, async () => {
    await stubOpenDirectoryDialog(electronApp, [filePath]);

    const { addMenuButton, openApiSpecMenuItem } = buildApiSpecPanelLocators(page);
    await addMenuButton().click();
    await openApiSpecMenuItem().click();
  });
};

export const openCopiedApiSpecInEditor = async (
  page: Page,
  electronApp: ElectronApplication,
  {
    sourcePath,
    destDir,
    fileName,
    sidebarName
  }: {
    sourcePath: string;
    destDir: string;
    fileName: string;
    sidebarName: string;
  }
): Promise<string> => {
  const specPath = path.join(destDir, fileName);
  fs.copyFileSync(sourcePath, specPath);
  await openApiSpecFromDialog(page, electronApp, specPath);
  await openApiSpecSidebarItem(page, sidebarName);
  await buildApiSpecPanelLocators(page).specEditor().waitFor();
  return specPath;
};

export const createApiSpec = async (
  page: Page,
  electronApp: ElectronApplication,
  name: string,
  location: string
): Promise<void> => {
  await test.step(`Create API spec "${name}" in ${location}`, async () => {
    await stubOpenDirectoryDialog(electronApp, [location]);

    const {
      addMenuButton,
      createApiSpecMenuItem,
      createApiSpecModal,
      createApiSpecName,
      createApiSpecLocation
    } = buildApiSpecPanelLocators(page);
    await addMenuButton().click();
    await createApiSpecMenuItem().click();

    const modal = createApiSpecModal();
    await expect(modal).toBeVisible();

    await modal.getByLabel('Blank Spec').check();
    await createApiSpecName().fill(name);
    await createApiSpecLocation().click();
    await expect(createApiSpecLocation()).toHaveValue(location);

    await modal.getByTestId('modal-submit-btn').click();
    await expect(modal).toHaveCount(0);
  });
};

export const createApiSpecFromCollection = async (
  page: Page,
  electronApp: ElectronApplication,
  { name, collectionPath, environment, location }: { name: string; collectionPath: string; environment: string; location: string }
): Promise<void> => {
  await test.step(`Create API spec "${name}" from the collection in ${collectionPath}`, async () => {
    const {
      addMenuButton,
      createApiSpecMenuItem,
      createApiSpecModal,
      createApiSpecCollectionLocation,
      createApiSpecName,
      createApiSpecLocation
    } = buildApiSpecPanelLocators(page);
    await addMenuButton().click();
    await createApiSpecMenuItem().click();

    const modal = createApiSpecModal();
    await modal.getByLabel('Bruno Collection').check();
    await modal.getByTestId('api-spec-collection-source').getByRole('radio', { name: 'From filesystem', exact: true }).check();

    await stubOpenDirectoryDialog(electronApp, [collectionPath]);
    await createApiSpecCollectionLocation().click();
    await modal.getByTestId('api-spec-environment-trigger').filter({ hasText: environment }).waitFor();

    await createApiSpecName().fill(name);
    await stubOpenDirectoryDialog(electronApp, [location]);
    await createApiSpecLocation().click();
    await expect(createApiSpecLocation()).toHaveValue(location);

    await modal.getByTestId('modal-submit-btn').click();
    await modal.waitFor({ state: 'detached' });
    await page.locator('.request-tab.active').filter({ hasText: `${name}.yaml` }).waitFor({ state: 'visible' });
  });
};

export const createApiSpecFromWorkspaceCollection = async (
  page: Page,
  { name, collectionName }: { name: string; collectionName: string }
): Promise<void> => {
  await test.step(`Create API spec "${name}" from workspace collection "${collectionName}"`, async () => {
    const {
      addMenuButton,
      createApiSpecMenuItem,
      createApiSpecModal,
      workspaceCollectionDropdown,
      workspaceCollectionMenuItem,
      createApiSpecName,
      createApiSpecLocation
    } = buildApiSpecPanelLocators(page);

    await addMenuButton().click();
    await createApiSpecMenuItem().click();

    const modal = createApiSpecModal();
    await modal.getByLabel('Bruno Collection').check();
    await modal.getByTestId('api-spec-collection-source').getByRole('radio', { name: 'From workspace', exact: true }).check();

    await workspaceCollectionDropdown().click();
    await workspaceCollectionMenuItem(collectionName).click();
    await workspaceCollectionDropdown().filter({ hasText: collectionName }).waitFor({ state: 'visible' });

    await createApiSpecName().fill(name);
    await createApiSpecLocation().and(page.locator('input:not([value=""])')).waitFor();

    await modal.getByTestId('modal-submit-btn').click();
    await expect(modal).toHaveCount(0);
    await page.locator('.request-tab.active').filter({ hasText: `${name}.yaml` }).waitFor({ state: 'visible' });
  });
};

export const openApiSpecSidebarItem = async (page: Page, name: string): Promise<void> => {
  await test.step(`Open API spec sidebar item "${name}"`, async () => {
    const { sidebarItem } = buildApiSpecPanelLocators(page);
    await sidebarItem(name).click();
  });
};

export const typeIntoApiSpecEditor = async (page: Page, text: string): Promise<void> => {
  await test.step(`Type "${text}" at the top of the API spec editor`, async () => {
    const editor = buildApiSpecPanelLocators(page).specEditor();
    await editor.waitFor();
    await editor.evaluate((node: any) => {
      node.CodeMirror.setCursor({ line: 0, ch: 0 });
      node.CodeMirror.focus();
    });
    await page.keyboard.type(text);
  });
};

export const getApiSpecEditorValue = async (page: Page): Promise<string> => {
  const editor = buildApiSpecPanelLocators(page).specEditor();
  await editor.waitFor();
  return editor.evaluate((node: any) => node.CodeMirror.getValue() as string);
};

export const closeOtherTabsFrom = async (page: Page, tabLabel: string): Promise<void> => {
  await test.step(`Close every tab except "${tabLabel}"`, async () => {
    await page
      .locator('.request-tab')
      .filter({ hasText: tabLabel })
      .locator('.tab-label')
      .click({ button: 'right', position: { x: 5, y: 5 } });

    const dropdown = page.locator('.tippy-box.dropdown');
    await dropdown.waitFor({ state: 'visible' });
    await dropdown.locator('[role="menuitem"][data-item-id="close-others"]').click();
  });
};

export const pressSaveShortcut = async (page: Page): Promise<void> => {
  await test.step('Press the save shortcut', async () => {
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+s' : 'Control+s');
  });
};

export const clickApiSpecSaveIcon = async (page: Page): Promise<void> => {
  await test.step('Click the API spec save icon', async () => {
    await buildApiSpecPanelLocators(page).saveIcon().click();
  });
};

export const closeApiSpecTab = async (page: Page, tabLabel: string): Promise<void> => {
  await test.step(`Close the "${tabLabel}" tab`, async () => {
    const { specTab } = buildApiSpecPanelLocators(page);
    const tab = specTab(tabLabel);
    await tab.hover();
    await tab.getByTestId('request-tab-close-icon').click();
  });
};

const openRowActionsMenu = async (page: Page, row: Locator): Promise<void> => {
  await row.focus();
  await row.getByTestId('api-spec-actions').click();
  await buildApiSpecRowMenuLocators(page).menuItems().first().waitFor({ state: 'visible' });
};

export const openApiSpecRowMenu = async (page: Page, name: string): Promise<void> => {
  await test.step(`Open the actions menu of API spec "${name}"`, async () => {
    await openRowActionsMenu(page, buildApiSpecPanelLocators(page).sidebarRow(name));
  });
};

export const chooseApiSpecRowAction = async (page: Page, name: string, actionId: string): Promise<void> => {
  await openApiSpecRowMenu(page, name);
  await test.step(`Choose "${actionId}"`, async () => {
    await buildApiSpecRowMenuLocators(page).menuItem(actionId).click();
  });
};

const removeApiSpecRow = async (page: Page, row: Locator): Promise<void> => {
  const { menuItem, removeSubmit } = buildApiSpecRowMenuLocators(page);
  await openRowActionsMenu(page, row);
  await menuItem('remove').click();
  await removeSubmit().click();
};

export const removeApiSpecFromWorkspace = async (page: Page, name: string): Promise<void> => {
  await test.step(`Remove API spec "${name}" from the workspace`, async () => {
    const { sidebarRow } = buildApiSpecPanelLocators(page);
    await removeApiSpecRow(page, sidebarRow(name).first());
  });
};

export const removeAllApiSpecsFromWorkspace = async (page: Page): Promise<void> => {
  await test.step('Remove every API spec from the workspace', async () => {
    const { sidebarRows, section } = buildApiSpecPanelLocators(page);
    const { removeSubmit } = buildApiSpecRowMenuLocators(page);

    if ((await section().count()) === 0) return;
    await expandApiSpecsSection(page);

    for (let pass = 0; pass < 20; pass += 1) {
      const remaining = await sidebarRows().count();
      if (remaining === 0) return;

      await removeApiSpecRow(page, sidebarRows().first());
      await expect(sidebarRows()).toHaveCount(remaining - 1);
      await expect(removeSubmit()).toHaveCount(0);
    }
  });
};
