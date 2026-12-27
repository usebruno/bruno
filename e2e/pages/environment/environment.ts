import { expect, Page, test } from '../../playwright';
import { buildTitleBarLocators } from '../app-shell/title-bar';
import { buildCollectionHeaderLocators } from '../collection/header';

export type EnvironmentScope = 'collection' | 'global';
export type EnvironmentTableColumn = 'name' | 'value' | 'description';

// The workspace-home "Environments" tab renders the same global-scoped editor as the
// standalone "Global Environments" tab and shares its label, so both are located by
// the tab type carried in their testid rather than by text.
const workspaceEnvTab = (page: Page) => page.getByTestId('request-tab-workspaceEnvironments');

// Create Environment (collection) and Create Global Environment are separate modals.
const createEnvModal = (page: Page) =>
  page.getByTestId('create-environment-modal').or(page.getByTestId('create-global-environment-modal'));

// A variables row keyed by its name. The environment editor names its rows
// `env-var-row-<name>`; collection Vars tables use EditableTable's
// `data-row-name`, so they're scoped to those tables to stay unambiguous.
const varRowByName = (page: Page, name: string) =>
  page
    .getByTestId(`env-var-row-${name}`)
    .or(page.getByTestId(/^collection-vars-(req|res)$/).locator(`tr[data-row-name="${name}"]`));

export type EnvironmentMenuItemId = 'export' | 'rename' | 'duplicate' | 'select-all' | 'delete';

const SCOPE_PREFIX = {
  collection: 'collection',
  global: 'workspace'
};

const DELETE_MODAL_PREFIX = {
  collection: 'delete-environments',
  global: 'delete-global-environments'
};

// Ctrl on Windows/Linux, Cmd on macOS.
export const IS_MAC = process.platform === 'darwin';
export const SELECT_MODIFIER: 'Meta' | 'Control' = IS_MAC ? 'Meta' : 'Control';

export const SELECT_ALL_KEY = `${SELECT_MODIFIER}+KeyA`;
// macOS has no Delete key: Cmd+Backspace. Windows/Linux use the plain Delete key.
export const DELETE_KEY = IS_MAC ? 'Meta+Backspace' : 'Delete';

/**
 * Locators for the environments list actions of one scope
 */
const buildEnvSidebarActionsLocators = (page: Page, scope: EnvironmentScope = 'collection') => {
  const scopedTestId = (suffix: string) => page.getByTestId(`${SCOPE_PREFIX[scope]}-${suffix}`);
  const deleteModalPrefix = DELETE_MODAL_PREFIX[scope];
  const rows = () => scopedTestId('env-list-item');
  const envRow = (name: string) => rows().filter({ has: page.getByText(name, { exact: true }) });
  const selectedRows = () => rows().and(page.getByRole('option', { selected: true }));

  return {
    // The row of the environment with exactly this name.
    row: envRow,
    rowActivateButton: (name: string) => envRow(name).getByTestId('env-activate-btn'),
    rowMenuButton: (name: string) => envRow(name).getByTestId('env-row-menu-btn'),
    rowMenuItem: (id: EnvironmentMenuItemId) => page.getByTestId(`env-row-menu-${id}`),
    rowMenuShortcut: (id: EnvironmentMenuItemId) => page.getByTestId(`env-row-menu-${id}-shortcut`),

    // Right-click context menu.
    contextMenu: () => page.getByTestId('env-context-menu-dropdown'),
    contextMenuItem: (id: EnvironmentMenuItemId) => page.getByTestId(`env-context-menu-${id}`),
    contextMenuShortcut: (id: EnvironmentMenuItemId) => page.getByTestId(`env-context-menu-${id}-shortcut`),

    // The Environments section body: the list, the empty space under it and the search box.
    sectionBody: () => scopedTestId('environments-section-content'),
    emptyState: () => scopedTestId('env-empty'),

    rows,
    rowNames: () => scopedTestId('env-name'),
    searchInput: () => scopedTestId('env-search-input'),

    // The create row offered when the search matches no environment.
    createFromSearch: () => scopedTestId('env-create-from-search'),
    createFromSearchError: () => scopedTestId('env-create-from-search-error'),

    selectedRows,
    selectedRowNames: () => selectedRows().getByTestId(`${SCOPE_PREFIX[scope]}-env-name`),

    rowRenameInput: () => page.getByTestId('env-rename-name-input'),

    deleteModal: {
      root: () => page.getByTestId(`${deleteModalPrefix}-modal`),
      confirm: () => page.getByTestId(`${deleteModalPrefix}-modal-submit-btn`),
      activeWarning: () => page.getByTestId(`${deleteModalPrefix}-active-warning`)
    },

    copyModal: {
      root: () => page.getByTestId('copy-environment-modal'),
      nameInput: () => page.getByTestId('copy-environment-name-input'),
      submit: () => page.getByTestId('copy-environment-modal-submit-btn')
    }
  };
};

const environmentItemLocator = (page: Page, name: string) => page.locator('.environment-item').filter({ hasText: name });
const importModalRoot = (page: Page, scope: EnvironmentScope) =>
  page.getByTestId(scope === 'global' ? 'import-global-environment-modal' : 'import-environment-modal');
const exportModalRoot = (page: Page) => page.locator('.bruno-modal').filter({ hasText: 'Export Environments' });

export const buildEnvironmentLocators = (page: Page) => ({
  sidebarActions: buildEnvSidebarActionsLocators(page),
  workspaceSidebarActions: buildEnvSidebarActionsLocators(page, 'global'),
  selector: () => page.getByTestId('environment-selector-trigger'),
  collectionTab: () => page.getByTestId('env-tab-collection'),
  globalTab: () => page.getByTestId('env-tab-global'),
  envOption: (name: string) =>
    page.getByTestId('env-list-item').filter({ has: page.getByText(name, { exact: true }) }),
  listOption: (name: string) => page.getByTestId('env-list-item').filter({ hasText: name }),
  listOptionBadge: (name: string) =>
    page
      .getByTestId('env-list-item')
      .filter({ has: page.getByText(name, { exact: true }) })
      .getByTestId('color-badge'),
  currentEnvironment: () => page.getByTestId('environment-selector-trigger'),
  configureButton: () => page.getByTestId('configure-env'),
  saveButton: () => page.getByTestId('save-env'),
  varRow: (name: string) => page.getByTestId(`env-var-row-${name}`),
  // Every row's testid carries its variable name, so the prefix matches them all.
  varRows: () => page.getByTestId(/^env-var-row-/),
  // The Name column's input within a row found by its current name.
  varRowNameInput: (name: string) => page.getByTestId(`env-var-row-${name}`).getByTestId('env-var-name-input'),
  // Name column's sort-cycle button (Variables tab only).
  sortToggle: () => page.getByTestId('column-sort-toggle'),
  variablesTable: () => page.getByTestId('env-vars-table'),
  columnHeader: (column: EnvironmentTableColumn) => page.getByTestId(`env-vars-header-${column}`),
  // Divider on the right edge of a column header. dragging it resizes that column and the next one.
  columnResizeHandle: (column: Exclude<EnvironmentTableColumn, 'description'>) =>
    page.getByTestId(`env-vars-resize-handle-${column}`),
  // Present only when dragging is enabled for this row.
  dragHandle: (name: string) => page.getByTestId(`env-var-row-${name}`).getByTestId('drag-handle'),
  // Every visible row's Name input, in on-screen order.
  visibleNameInputs: () => page.getByTestId(/^env-var-row-/).getByTestId('env-var-name-input'),
  // Rows for `name` whose CodeMirror value matches `value`. Useful when two rows
  // share a name (e.g. enabled + disabled twins after a script write).
  varRowsByValue: (name: string, value: string | RegExp) =>
    page.getByTestId(`env-var-row-${name}`)
      .filter({ has: page.getByTestId(/^test-multiline-editor-\d+\.value$/).locator('.CodeMirror-line', { hasText: value }) }),
  // Eye icon that masks/reveals a secret variable's value.
  varRowEyeToggle: (name: string) => page.getByTestId(`env-var-row-${name}`).getByTestId('secret-reveal-toggle'),
  varRowValueCell: (name: string) => page.getByTestId(`env-var-row-${name}`).getByTestId(/^test-multiline-editor-\d+\.value$/),
  varRowValueEditor: (name: string) =>
    page.getByTestId(`env-var-row-${name}`).getByTestId(/^test-multiline-editor-\d+\.value$/).locator('.CodeMirror').first(),
  varRowValueLine: (name: string) =>
    page.getByTestId(`env-var-row-${name}`).getByTestId(/^test-multiline-editor-\d+\.value$/).locator('.CodeMirror-line').first(),
  varRowLine: (name: string) =>
    page.getByTestId(`env-var-row-${name}`).getByTestId(/^test-multiline-editor-\d+\.value$/).locator('.CodeMirror-line').first(),
  // Inline name-validation error icon(s) — within a named row, or across the whole editor.
  varRowError: (name: string) => page.getByTestId(`env-var-row-${name}`).getByTestId('env-var-name-error'),
  varErrors: () => page.getByTestId('env-var-name-error'),
  // The trailing empty "add new variable" row's name input.
  addRowNameInput: () => page.getByTestId('env-var-name-input').last(),
  // The variables table's scroll container. The table is virtualized, so rows outside the
  // rendered window reach the DOM only once this element is scrolled to them.
  variablesScroller: () =>
    page.locator('.table-container').filter({ has: page.locator('tr[data-testid^="env-var-row-"]') }),
  // A row addressed by its formik index rather than its name — the only handle on a row that
  // has no name yet, and one that survives the empty row the table appends while it is filled in.
  variableValueEditor: (index: number) =>
    page.locator(`[data-testid="test-multiline-editor-${index}.value"]`).locator('.CodeMirror').first(),
  addVariableButton: () => page.getByTestId('add-variable'),
  // The Name column's input in the row at a given formik index (its cell carries the index).
  variableNameInput: (index: number) => page.getByTestId(`env-var-name-cell-${index}`).getByTestId('env-var-name-input'),
  variableDescriptionEditor: (index: number) =>
    page.getByTestId(`test-multiline-editor-${index}.description`).locator('.CodeMirror'),
  varRowDescriptionEditor: (name: string) =>
    page.getByTestId(`env-var-row-${name}`).getByTestId(/^test-multiline-editor-\d+\.description$/).locator('.CodeMirror').first(),
  variableRowByName: (name: string) => varRowByName(page, name),
  // Targets the `.CodeMirror` wrapper (not `.CodeMirror-line`) so single-line and
  // multi-line values (e.g. formatted JSON for @object vars) are both covered —
  // CodeMirror renders each visual line as a separate `.CodeMirror-line`, so
  // matching on the wrapper is the only way to get the full concatenated text.
  variableValue: (name: string) =>
    varRowByName(page, name).getByTestId(/^test-multiline-editor-\d+\.value$/).locator('.CodeMirror').first(),
  createEnvButton: () => page.getByTestId('create-env'),
  settingsCreateButton: () => page.getByTestId('create-environment'),
  settingsCreateNameInput: () => page.getByTestId('env-create-name-input'),
  settingsCreateSaveButton: () => page.getByTestId('env-create-save'),
  createModal: () => createEnvModal(page),
  createModalNameInput: () => page.getByTestId('environment-name-input'),
  createModalCreateButton: () => createEnvModal(page).getByRole('button', { name: 'Create', exact: true }),
  envNameInput: () => page.getByTestId('environment-name-input'),
  settingsListItem: (name: string) => environmentItemLocator(page, name),
  activatedCheckmark: (name: string) => environmentItemLocator(page, name).locator('.activated-checkmark'),
  // Variables and secrets each live on their own tab in the environment editor.
  variablesTab: () => page.getByTestId('responsive-tab-variables'),
  secretsTab: () => page.getByTestId('responsive-tab-secrets'),
  // Count badge on a tab ('variables' | 'secrets'); scoped to the visible tab so the hidden
  // measurement copy (which carries no responsive-tab testid) is excluded.
  tabCount: (tab: string) => page.getByTestId(`responsive-tab-${tab}`).getByTestId('env-tab-count'),
  saveTab: () => page.getByTestId('save-env'),
  resetTab: () => page.getByTestId('reset-env'),
  saveAll: () => page.getByTestId('save-all-env'),
  searchInput: () => page.getByTestId('env-search-input'),
  searchClearBtn: () => page.getByTestId('env-search-input-clear'),
  listItem: (name?: string) => name ? page.getByTestId('env-list-item').filter({ hasText: name }) : page.getByTestId('env-list-item'),
  // "Inherits from" picker in the environment editor header, and its menu options.
  // Menu item ids are the parent environment names, lowercased by MenuDropdown.
  inheritsFromAction: () => page.getByTestId('env-inherits-from-action'),
  inheritsFromName: () => page.getByTestId('env-inherits-from-action').locator('.inherits-from-name'),
  inheritsFromOption: (name: string) => page.getByTestId(`env-inherits-from-${name.toLowerCase()}`),
  inheritsFromNoneOption: () => page.getByTestId('env-inherits-from-no-environment'),
  missingInheritedEnvironment: () => page.getByTestId('env-missing-inherited-environment'),
  // Rows merged in from an ancestor environment; they are read-only.
  inheritedSection: () => page.getByTestId('env-var-section-inherited'),
  inheritedSectionToggle: () => page.getByTestId('env-var-section-toggle-inherited'),
  sectionCount: (section: string) => page.getByTestId(`env-var-section-${section}`).locator('.section-count'),
  inheritedVarRow: (name: string) => page.getByTestId(`env-inherited-var-row-${name}`),
  inheritedVarValue: (name: string) => page.getByTestId(`env-inherited-var-row-${name}`).locator('.inherited-value'),
  inheritedVarDataType: (name: string) =>
    page.getByTestId(`env-inherited-var-row-${name}`).getByTestId('inherited-data-type'),
  inheritedVarSource: (name: string) => page.getByTestId(`env-inherited-var-row-${name}`).getByTestId('inherited-source'),
  inheritedVarEyeToggle: (name: string) =>
    page.getByTestId(`env-inherited-var-row-${name}`).getByTestId('inherited-secret-reveal-toggle'),
  inheritedVarEnabledCheckbox: (name: string) =>
    page.getByTestId(`env-inherited-var-row-${name}`).locator('input[type="checkbox"]'),
  inheritedVarEditableFields: (name: string) =>
    page.getByTestId(`env-inherited-var-row-${name}`).locator('input:not([type="checkbox"]), .CodeMirror'),
  detailsTitle: () => page.getByTestId('env-details-title'),
  copyAction: () => page.getByTestId('env-copy-action'),
  deleteAction: () => page.getByTestId('env-delete-action'),
  noResults: () => page.getByTestId('env-no-results'),
  varsNoResults: () => page.getByTestId('env-vars-no-results'),
  noEnvironmentItem: () => page.getByTestId('env-no-environment-item'),
  searchAction: () => page.getByTestId('env-search-action'),
  renameAction: () => page.getByTestId('env-rename-action'),
  renameInput: () => page.getByTestId('env-rename-input'),
  savedToast: () => page.getByText('Changes saved successfully').last(),
  collectionEnvTab: () => page.getByTestId('request-tab-environment-settings'),
  globalEnvTab: () => page.getByTestId('request-tab-global-environment-settings'),
  unsavedModal: {
    closeWithoutSave: () => page.getByTestId('env-unsaved-close-without-save'),
    cancel: () => page.getByTestId('env-unsaved-cancel'),
    saveAndClose: () => page.getByTestId('env-unsaved-save-and-close')
  },
  importEmptyStateButton: () => page.getByTestId('empty-state-import-env-btn'),
  importSettingsButton: () => page.getByTestId('import-environment-btn'),
  importModal: (scope: 'collection' | 'global') => importModalRoot(page, scope),
  importModalTitle: (scope: 'collection' | 'global') => importModalRoot(page, scope).getByTestId('modal-title'),
  importFileTrigger: (scope: 'collection' | 'global') =>
    page.getByTestId(scope === 'global' ? 'import-global-environment' : 'import-environment'),
  sidebarListItem: (scope: 'collection' | 'global', name: string) =>
    page
      .getByTestId(scope === 'global' ? 'workspace-env-list-item' : 'collection-env-list-item')
      .filter({ hasText: name }),
  // Exact-name variant — `sidebarListItem` substring-matches, so "Production" also matches
  // "Production copy"; use this when a batch can contain both a name and its copy suffix.
  sidebarListItemExact: (scope: 'collection' | 'global', name: string) =>
    page
      .getByTestId(scope === 'global' ? 'workspace-env-list-item' : 'collection-env-list-item')
      .filter({ has: page.getByText(name, { exact: true }) }),
  exportAction: () => page.locator('button[title="Export environment"]'),
  exportModal: {
    root: () => exportModalRoot(page),
    deselectAll: () => exportModalRoot(page).getByRole('button', { name: 'Deselect All' }),
    environmentCheckbox: (name: string) =>
      exportModalRoot(page)
        .locator('label.environment-item')
        .filter({ has: page.getByText(name, { exact: true }) })
        .locator('input[type="checkbox"]'),
    inheritanceWarning: () => exportModalRoot(page).getByTestId('env-export-inheritance-warning'),
    singleFileFormat: () => exportModalRoot(page).getByRole('radio', { name: 'Single JSON file' }),
    location: () => exportModalRoot(page).locator('#export-location'),
    submit: () => exportModalRoot(page).getByRole('button', { name: /^Export \d+ Environments?$/ })
  },
  varRowEnabledCheckbox: (name: string) =>
    page.getByTestId(`env-var-row-${name}`).getByTestId('env-var-enabled-checkbox'),
  varRowDeleteButton: (name: string) => page.getByTestId(`env-var-row-${name}`).getByTestId('env-var-delete-btn'),
  resetButton: () => page.getByTestId('reset-env'),
  workspaceEnvTab: () => workspaceEnvTab(page),
  workspaceEnvTabDraftIcon: () => workspaceEnvTab(page).getByTestId('tab-draft-icon'),
  // The `.env` files section is shared by the collection and workspace environment editors.
  dotEnvSection: () => page.getByTestId('dotenv-files-section'),
  createDotEnvFileButton: () => page.getByTestId('create-dotenv-file'),
  dotEnvNameInput: () => page.getByTestId('dotenv-name-input'),
  dotEnvFileItem: (filename: string) =>
    page.getByTestId('dotenv-file-item').filter({ has: page.getByText(filename, { exact: true }) }),
  dotEnvVarRow: (name: string) => page.getByTestId(`dotenv-var-row-${name}`),
  // The trailing empty "add new variable" row's name input.
  dotEnvAddRowNameInput: () => page.getByTestId('dotenv-var-name-input').last(),
  dotEnvVarValueEditor: (name: string) =>
    page.getByTestId(`dotenv-var-row-${name}`).getByTestId(/^test-multiline-editor-\d+\.value$/).locator('.CodeMirror').first(),
  saveDotEnvButton: () => page.getByTestId('save-dotenv'),
  resetDotEnvButton: () => page.getByTestId('reset-dotenv'),
  importSubmitButton: (scope: 'collection' | 'global') =>
    page.getByTestId(scope === 'global' ? 'import-global-environment-modal-submit-btn' : 'import-environment-modal-submit-btn'),
  importTotalCount: () => page.getByTestId('env-import-total-count'),
  importDuplicatesWarning: () => page.getByTestId('import-duplicates-warning'),
  importInvalidWarning: () => page.getByTestId('import-invalid-warning'),
  importDuplicatesGroup: () => page.getByTestId('env-import-duplicates-group'),
  importDuplicatesCount: () => page.getByTestId('env-import-duplicates-count'),
  importNewGroup: () => page.getByTestId('env-import-new-group'),
  importNewCount: () => page.getByTestId('env-import-new-count'),
  importDuplicatesGroupSelectAllCheckbox: () => page.getByTestId('env-import-duplicates-group-checkbox'),
  importNewGroupSelectAllCheckbox: () => page.getByTestId('env-import-new-group-checkbox'),
  importSelectedCount: () => page.getByTestId('env-import-selected-count'),
  importReviewItem: (name: string) => page.getByTestId('env-import-item').filter({ has: page.getByText(name, { exact: true }) }),
  importItemCheckbox: (name: string) => buildEnvironmentLocators(page).importReviewItem(name).getByTestId('env-import-item-checkbox'),
  importCreateNewButton: (name: string) => buildEnvironmentLocators(page).importReviewItem(name).getByTestId('env-import-create-new-btn'),
  importReplaceButton: (name: string) => buildEnvironmentLocators(page).importReviewItem(name).getByTestId('env-import-replace-btn'),
  importReviewItemNames: () => page.getByTestId('env-import-item').locator('.env-name'),
  importInvalidGroup: () => page.getByTestId('env-import-invalid-group'),
  importInvalidCount: () => page.getByTestId('env-import-invalid-count'),
  importInvalidItem: (fileName: string) => page.getByTestId('env-import-invalid-item').filter({ has: page.getByText(fileName, { exact: true }) })
});

/**
 * Opens the environment selector dropdown
 * @param page - The page object
 * @returns void
 */
export const openEnvironmentDropdown = async (page: Page) => {
  const trigger = buildCollectionHeaderLocators(page).envSelectorTrigger();
  const searchInput = buildEnvironmentLocators(page).searchInput();

  await test.step('Open dropdown', async () => {
    await trigger.waitFor({ state: 'visible' });
    await trigger.click();
    await searchInput.waitFor({ state: 'visible' });
  });
};

/**
 * Closes the environment selector dropdown if it is open, by clicking its trigger again.
 * @param page - The page object
 * @returns void
 */
export const closeEnvironmentSelector = async (page: Page) => {
  const trigger = buildCollectionHeaderLocators(page).envSelectorTrigger();
  await trigger.click();
};

/**
 * Deactivates the focused collection's environment via the dropdown's
 * "No Environment" entry.
 * @param page - The page object
 * @returns void
 */
export const selectNoEnvironment = async (page: Page) => {
  const environment = buildEnvironmentLocators(page);

  await test.step('Select "No Environment"', async () => {
    await environment.selector().click();
    await environment.noEnvironmentItem().click();
    await environment.selector().filter({ hasText: 'No Environment' }).waitFor({ state: 'visible' });
  });
};

/**
 * Opens the workspace-level Environments tab, which edits global-scoped environments.
 * The workspace header's environment selector offers Configure once an environment exists;
 * with none, its Create dialog opens the tab after creating one (named by `firstEnvironmentName`).
 * @param page - The page object
 * @param firstEnvironmentName - Name for the environment created when the workspace has none
 */
export const openWorkspaceEnvironmentsTab = async (page: Page, firstEnvironmentName = 'Default') => {
  await test.step('Open the workspace Environments tab', async () => {
    const locators = buildEnvironmentLocators(page);
    await buildTitleBarLocators(page).homeButton().click();
    await buildCollectionHeaderLocators(page).envSelectorTrigger().click();

    const configureButton = locators.configureButton();
    await configureButton.or(locators.createEnvButton()).waitFor();
    if (await configureButton.isVisible()) {
      await configureButton.click();
    } else {
      await locators.createEnvButton().click();
      await locators.createModalNameInput().fill(firstEnvironmentName);
      await locators.createModalCreateButton().click();
    }
    await page
      .locator('.request-tab.active')
      .locator('.tab-label')
      .filter({ hasText: /^\s*Environments\s*$/ })
      .waitFor({ state: 'visible' });
  });
};

/**
 * Creates an environment from the environment editor's sidebar, using the inline
 * create row rather than the environment selector dropdown.
 * @param page - The page object
 * @param name - Environment name
 * @param scope - Environment scope the editor is showing
 */
export const createEnvironmentFromSidebar = async (
  page: Page,
  name: string,
  scope: EnvironmentScope = 'global'
) => {
  await test.step(`Create ${scope} environment "${name}"`, async () => {
    const environment = buildEnvironmentLocators(page);

    await environment.settingsCreateButton().click();
    const nameInput = environment.settingsCreateNameInput();
    await nameInput.waitFor({ state: 'visible' });
    await nameInput.fill(name);
    await nameInput.press('Enter');

    await environment.sidebarListItem(scope, name).waitFor({ state: 'visible' });
  });
};

/**
 * Creates a `.env` file from the environment editor's `.env Files` section.
 * @param page - The page object
 * @param filename - Name of the file to create (must start with `.env`)
 */
export const createDotEnvFile = async (page: Page, filename = '.env') => {
  await test.step(`Create "${filename}" file`, async () => {
    const environment = buildEnvironmentLocators(page);

    await environment.dotEnvSection().click();
    await environment.createDotEnvFileButton().click();
    await environment.dotEnvNameInput().fill(filename);
    await environment.dotEnvNameInput().press('Enter');

    await environment.dotEnvFileItem(filename).waitFor({ state: 'visible' });
  });
};

/**
 * Adds a variable to the `.env` file currently open in the environment editor.
 * @param page - The page object
 * @param name - Variable name
 * @param value - Variable value
 */
export const addDotEnvVariable = async (page: Page, name: string, value: string) => {
  await test.step(`Add "${name}" to the open .env file`, async () => {
    const environment = buildEnvironmentLocators(page);

    await environment.dotEnvAddRowNameInput().fill(name);
    await environment.dotEnvVarRow(name).waitFor({ state: 'visible' });

    await environment.dotEnvVarValueEditor(name).click();
    await page.keyboard.type(value);
  });
};

/**
 * Cmd/Ctrl-click each row in turn. Only the clicked rows are selected, not the environment that is open in the editor.
 */
export const ctrlClickRows = async (page: Page, names: string[], scope: EnvironmentScope = 'collection') => {
  const { row } = buildEnvSidebarActionsLocators(page, scope);

  await test.step(`Cmd/Ctrl-click ${names.join(', ')}`, async () => {
    for (const name of names) {
      await row(name).click({ modifiers: [SELECT_MODIFIER] });
    }
  });
};

// Click in the empty space below the rows. This clears the selection.
export const clickEmptyListSpace = async (page: Page, scope: EnvironmentScope = 'collection') => {
  const { sectionBody, rows } = buildEnvSidebarActionsLocators(page, scope);

  await test.step('Click the empty space below the rows', async () => {
    const box = await sectionBody().boundingBox();
    const lastRowBox = await rows().last().boundingBox();
    if (!box || !lastRowBox) throw new Error('The environments section body or its rows are not visible');

    // Click just below the last row.
    const y = lastRowBox.y + lastRowBox.height - box.y + 8;
    if (y > box.height - 4) {
      throw new Error('There is no empty space below the rows to click, the section body is full');
    }

    await sectionBody().click({ position: { x: box.width / 2, y } });
  });
};

export const openRowContextMenu = async (page: Page, name: string, scope: EnvironmentScope = 'collection') => {
  const { row, contextMenu } = buildEnvSidebarActionsLocators(page, scope);

  await test.step(`Right-click "${name}"`, async () => {
    await row(name).click({ button: 'right' });
    await contextMenu().waitFor({ state: 'visible' });
    // The menu takes focus a frame after it shows, and handles Escape only once it has focus.
    await expect.poll(() => contextMenu().evaluate((el) => el.contains(document.activeElement))).toBe(true);
  });
};

/**
 * Delete every workspace (global) environment from the open workspace Environments tab.
 * Workspace environments persist across tests, so this keeps them isolated.
 */
export const deleteAllWorkspaceEnvironments = async (page: Page) => {
  await test.step('Delete all workspace environments', async () => {
    const { row, rows, rowNames, emptyState, searchInput, rowMenuButton, rowMenuItem, deleteModal }
      = buildEnvSidebarActionsLocators(page, 'global');

    await page.keyboard.press('Escape');

    // A search left in the box hides rows, so the list would look empty while environments still exist.
    await searchInput().fill('');

    // Wait for the list to settle (a row or the empty state), so a list that is still rendering isn't read as empty.
    await rows().first().or(emptyState()).waitFor({ state: 'visible' });

    const names = await rowNames().allTextContents();
    if (names.length === 0) return;

    // A selection left over from a test hides the row menu of its rows, so start over with a plain click.
    await rows().first().click();

    for (const name of names) {
      await rowMenuButton(name).click();
      await rowMenuItem('delete').click();
      await deleteModal.confirm().click();
      await deleteModal.root().waitFor({ state: 'hidden' });
      await row(name).waitFor({ state: 'detached' });
    }
  });
};
