import { test, expect, Page, Locator, ElectronApplication } from '../playwright';
import { stubOpenDirectoryDialog } from '../utils/stubs';

// Locators for the Mock Server dashboard, routes table, request log, and related modals.
export const buildMockServerLocators = (page: Page) => ({
  collectionRow: (name: string) =>
    page.getByTestId('sidebar-collection-row').filter({ hasText: new RegExp(`^${name}$`) }),
  collectionName: (name: string) =>
    page.locator('#sidebar-collection-name').filter({ hasText: new RegExp(`^${name}$`) }),
  collectionActionsIcon: (name: string) =>
    page.getByTestId('sidebar-collection-row').filter({ hasText: new RegExp(`^${name}$`) }).locator('.collection-actions .icon'),
  createMockServerMenuItem: () => page.getByTestId('collection-actions-create-mock-server'),
  collectionHeaderMoreActions: () => page.getByTestId('more-actions'),
  collectionHeaderMockServer: () => page.getByTestId('more-actions-mock-server'),

  dashboard: () => page.getByTestId('mock-server-dashboard'),
  dashboardNameInput: () => page.getByTestId('mock-server-title-input'),
  statusText: () => page.getByTestId('mock-server-status-text'),
  statusDot: () => page.getByTestId('mock-server-status-dot'),
  startBtn: () => page.getByTestId('mock-server-start-btn'),
  stopBtn: () => page.getByTestId('mock-server-stop-btn'),
  refreshBtn: () => page.getByTestId('mock-server-refresh-btn'),
  copyUrl: () => page.getByTestId('mock-server-copy-url'),
  delayInput: () => page.getByTestId('mock-server-delay-input'),
  stats: () => page.getByTestId('mock-server-stats'),

  tabResponses: () => page.getByTestId('mock-server-tab-responses'),
  tabRoutes: () => page.getByTestId('mock-server-tab-routes'),
  tabRoutesCount: () => page.getByTestId('tab-routes-count'),
  tabLog: () => page.getByTestId('mock-server-tab-log'),

  responseOpenBtn: (name: string) => page.locator('[data-testid^="mock-response-open-"]').filter({ hasText: name }),
  responseOpenBtns: () => page.locator('[data-testid^="mock-response-open-"]'),
  responseUnsupportedRow: (name: string) => page.locator('[data-testid^="mock-response-unsupported-"]').filter({ hasText: name }),
  responseTitle: () => page.getByTestId('mock-response-title'),
  responseNameInput: () => page.getByTestId('mock-response-name-input'),
  responseEditBtn: () => page.getByTestId('mock-response-edit-btn'),
  responseSaveBtn: () => page.getByTestId('mock-response-save-btn'),
  responseCancelBtn: () => page.getByTestId('mock-response-cancel-btn'),
  responseDeleteBtn: () => page.getByTestId('mock-response-delete-btn'),
  deleteResponseModal: () => page.getByTestId('delete-mock-response-modal'),
  deleteResponseSubmit: () => page.getByTestId('delete-mock-response-modal-submit-btn'),
  deleteResponseCancel: () => page.getByTestId('delete-mock-response-modal').getByRole('button', { name: 'Cancel' }),
  rulesEmptyState: () => page.getByTestId('mock-response-rules-empty'),
  rulesAddBtn: () => page.getByTestId('mock-response-add-rule-btn'),
  rulesLearnMore: () => page.getByTestId('mock-response-rules-learn-more'),
  rulesTable: () => page.getByTestId('mock-response-rules-table'),
  demoRequestTab: () => page.getByTestId('tab-demo-request'),
  tryStartServerBtn: () => page.getByTestId('mock-response-start-server-btn'),
  tryOptionsBtn: () => page.getByTestId('mock-response-try-options-btn'),
  sourceLabel: () => page.getByTestId('mock-server-source-label'),
  sourcePath: () => page.getByTestId('mock-server-source-path'),

  syncExamplesBtn: () => page.getByTestId('mock-response-sync-examples-btn'),
  createResponseBtn: () => page.getByTestId('mock-response-create-btn'),
  responsesEmptyTitle: () => page.getByTestId('mock-server-dashboard').getByText('No mock responses yet'),
  responsesEmptyText: () =>
    page.getByTestId('mock-server-dashboard').getByText('Create one to define the routes and responses this mock server serves.'),
  syncExamplesModal: () => page.getByTestId('sync-mock-examples-modal'),
  syncExamplesSubmit: () => page.getByTestId('sync-mock-examples-modal-submit-btn'),
  syncSuccessToast: () => page.getByText('Mock responses synced with collection examples'),

  createModal: () => page.locator('.bruno-modal-card'),
  modalTitle: () => page.locator('.bruno-modal-card').getByTestId('modal-title'),
  modalClose: () => page.locator('.bruno-modal-card').getByTestId('modal-close-button'),
  nameInput: () => page.getByTestId('mock-server-name-input'),
  advancedSettingsToggle: () => page.getByTestId('mock-server-advanced-settings-toggle'),
  portInput: () => page.getByTestId('mock-server-port-input'),
  settingsDelayInput: () => page.getByTestId('mock-server-settings-delay-input'),
  nameRequiredError: () => page.getByText('Name is required'),
  duplicateNameError: () => page.locator('.bruno-modal-card').getByText('A mock server with this name already exists'),
  nameMaxLengthError: () => page.getByText('Must be 255 characters or less'),
  collectionRequiredError: () => page.getByText('Collection is required'),
  specRequiredError: () => page.getByText('Select an API spec or browse for one'),
  portRequiredError: () => page.getByText('Port is required'),
  portMaxError: () => page.getByText('Port must be 65535 or less'),
  collectionSelect: () => page.getByTestId('mock-server-collection-select'),
  collectionSelectedOption: () =>
    page.getByTestId('mock-server-collection-select').getByRole('option', { selected: true }),
  modalSubmit: () => page.getByTestId('modal-submit-btn'),
  modalCancel: () => page.locator('.bruno-modal-card').getByRole('button', { name: 'Cancel' }),
  sidebarCreateBtn: () => page.getByTestId('mock-servers-create-btn'),
  sourceCollectionRadio: () => page.getByTestId('mock-server-source-collection'),
  sourceSpecRadio: () => page.getByTestId('mock-server-source-spec'),
  sourceManualRadio: () => page.getByTestId('mock-server-source-manual'),
  syncOnCreateCheckbox: () => page.getByTestId('mock-server-sync-on-create-checkbox'),
  specSelect: () => page.getByTestId('mock-server-spec-select'),
  specSelectedOption: () => page.getByTestId('mock-server-spec-select').locator('option:checked'),
  specOption: (name: string) => page.getByTestId('mock-server-spec-select').locator('option').filter({ hasText: name }),
  specBrowseBtn: () => page.getByTestId('mock-server-spec-browse-btn'),
  syncSpecBtn: () => page.getByTestId('mock-response-sync-spec-btn'),
  syncSpecSubmit: () => page.getByTestId('mock-response-sync-spec-modal-submit-btn'),
  syncSpecMissingFileError: (specPath: string) =>
    page.getByText(`File does not exist at "${specPath}". Please check the selected file and retry.`),
  settingsBtn: () => page.getByTestId('mock-server-settings-btn'),
  sidebarItems: () => page.locator('.mock-server-item'),
  sidebarItem: (name: string) => page.locator('.mock-server-item').filter({ hasText: name }),
  sidebarItemActions: (name: string) =>
    page.locator('.mock-server-item').filter({ hasText: name }).getByRole('button', { name: 'Mock server actions' }),
  sidebarMenuItem: (label: string) => page.getByRole('menuitem', { name: label, exact: true }),
  sidebarMenuItems: () => page.getByRole('menu').getByRole('menuitem'),
  deleteModalConfirm: () => page.getByTestId('delete-mock-server-modal-submit-btn'),
  sidebarSection: () => page.locator('.sidebar-section').filter({ hasText: 'Mock Servers' }),

  routeSearch: () => page.getByTestId('mock-server-route-search'),
  methodFilter: () => page.getByTestId('mock-server-method-filter'),
  routeRows: () => page.getByTestId('mock-server-routes-table').locator('tbody tr'),
  routeRow: (method: string, path: string) =>
    page.getByTestId('mock-server-routes-table')
      .locator('tbody tr')
      .filter({ has: page.locator('.method-badge', { hasText: new RegExp(`^${method}$`) }) })
      .filter({ has: page.locator('.route-path', { hasText: new RegExp(`^${path}$`) }) }),
  routesEmptyState: () =>
    page.getByTestId('mock-server-dashboard').getByText('No routes registered yet. Create mock responses to define routes for this server.'),

  matchFilter: () => page.getByTestId('mock-server-match-filter'),
  statusFilter: () => page.getByTestId('mock-server-status-filter'),
  logCount: () => page.getByTestId('mock-server-log-count'),
  logClear: () => page.getByTestId('mock-server-log-clear'),
  logEmptyState: () => page.getByText('No requests logged yet'),
  logRows: () => page.getByTestId('mock-server-log-table').locator('tr[data-testid^="mock-server-log-row-"]'),
  logEntry: (method: string, path: string, statusCode: string) =>
    page.getByTestId('mock-server-log-table')
      .locator('tr[data-testid^="mock-server-log-row-"]')
      .filter({ has: page.locator('.method-badge', { hasText: new RegExp(`^${method}$`) }) })
      .filter({ has: page.locator('.log-path', { hasText: new RegExp(`^${path}$`) }) })
      .filter({ has: page.locator('.status-code', { hasText: new RegExp(`^${statusCode}$`) }) }),
  logRowStatusCode: (row: Locator) => row.locator('.status-code'),
  logRowNoMatchLabel: (row: Locator) => row.locator('.no-match-label'),
  logMethodBadges: () => page.getByTestId('mock-server-log-table').locator('.method-badge'),
  logPaths: () => page.getByTestId('mock-server-log-table').locator('.log-path'),
  logNoMatchLabels: () => page.getByTestId('mock-server-log-table').locator('.no-match-label'),
  logStatusCodes: () => page.getByTestId('mock-server-log-table').locator('.status-code'),
  logDelayValue: () => page.getByTestId('mock-server-log-table').locator('[data-testid="column-delay"] span').first(),
  logDurationCell: () => page.getByTestId('mock-server-log-table').locator('[data-testid="column-duration"]').first(),

  filterOption: (label: string) => page.getByRole('option', { name: label, exact: true }),
  refreshToast: () => page.getByText(/Routes refreshed.*routes/).first()
});

// Open the mock server dashboard for a collection via the collection header overflow menu.
export const openMockServerTab = async (page: Page, collectionName: string) => {
  await test.step(`Open mock server tab for "${collectionName}"`, async () => {
    const ms = buildMockServerLocators(page);
    await ms.collectionName(collectionName).click();
    await ms.collectionHeaderMoreActions().click();
    await ms.collectionHeaderMockServer().click();
    await ms.dashboard().waitFor({ state: 'visible' });
  });
};

// Sync mock responses from collection examples. Waits for modal + toast; does not assert.
export const syncResponsesFromExamples = async (page: Page, collectionName: string) => {
  await test.step('Sync mock responses from collection examples', async () => {
    const ms = buildMockServerLocators(page);
    await openMockServerTab(page, collectionName);
    await ms.tabResponses().click();
    await ms.syncExamplesBtn().waitFor({ state: 'visible', timeout: 10000 });
    await ms.syncExamplesBtn().click();
    await ms.syncExamplesModal().waitFor({ state: 'visible', timeout: 10000 });
    await ms.syncExamplesSubmit().click();
    await ms.syncSuccessToast().waitFor({ state: 'visible', timeout: 10000 });
  });
};

// Start the mock server and return the port it reports.
export const startMockServer = async (page: Page): Promise<string> => {
  return await test.step('Start mock server', async () => {
    const ms = buildMockServerLocators(page);
    await ms.startBtn().click();
    const running = ms.statusText().filter({ hasText: /Running on port/ });
    await running.waitFor({ state: 'visible', timeout: 15000 });
    const text = await ms.statusText().innerText();
    const portMatch = text.match(/Running on port (\d+)/);
    if (!portMatch) {
      throw new Error(`Unable to parse mock server port from status: ${text}`);
    }
    return portMatch[1];
  });
};

// Stop the mock server and wait until status shows Stopped.
export const stopMockServer = async (page: Page) => {
  await test.step('Stop mock server', async () => {
    const ms = buildMockServerLocators(page);
    await ms.stopBtn().click();
    await ms.statusText().filter({ hasText: 'Stopped' }).waitFor({ state: 'visible', timeout: 15000 });
  });
};

// Open the create-mock-server modal from the Mock Servers sidebar section. Unlike the
// collection flow, this needs no collection, so it works in an empty workspace.
export const openCreateMockServerModal = async (page: Page) => {
  await test.step('Open the create mock server modal from the sidebar', async () => {
    const ms = buildMockServerLocators(page);
    await ms.sidebarCreateBtn().click();
    await ms.nameInput().waitFor({ state: 'visible', timeout: 10000 });
  });
};

// Open the create-mock-server flow from a collection's actions menu and submit a name.
export const createMockServerFromCollection = async (page: Page, collectionName: string, serverName: string, port?: string) => {
  await test.step(`Create mock server "${serverName}" for "${collectionName}"`, async () => {
    const ms = buildMockServerLocators(page);
    const collection = ms.collectionRow(collectionName);
    await collection.hover();
    await ms.collectionActionsIcon(collectionName).click();
    await ms.createMockServerMenuItem().waitFor({ state: 'visible', timeout: 10000 });
    await ms.createMockServerMenuItem().click();
    await ms.createModal().waitFor({ state: 'visible', timeout: 10000 });
    await ms.nameInput().fill(serverName);
    if (port) {
      await ms.advancedSettingsToggle().click();
      await ms.portInput().fill(port);
      await ms.portInput().blur();
    }
    await ms.modalSubmit().click();
    await ms.dashboard().waitFor({ state: 'visible', timeout: 10000 });
  });
};

// Open the Create Mock Server modal from the sidebar and create a collection-linked mock server.
export const createMockServerFromCollectionThroughModal = async (
  page: Page,
  collectionName: string,
  serverName: string,
  options?: { port?: string; syncOnCreate?: boolean }
) => {
  await test.step(`Create mock server "${serverName}" for "${collectionName}" through modal`, async () => {
    const ms = buildMockServerLocators(page);
    await ms.collectionRow(collectionName).waitFor({ state: 'visible' });
    await openCreateMockServerModal(page);
    await ms.nameInput().fill(serverName);
    await ms.sourceCollectionRadio().click();
    await ms.collectionSelect().selectOption({ label: collectionName });
    if (options?.syncOnCreate === false) {
      await ms.syncOnCreateCheckbox().uncheck();
    }
    if (options?.port) {
      await ms.advancedSettingsToggle().click();
      await ms.portInput().fill(options.port);
      await ms.portInput().blur();
    }
    await ms.modalSubmit().click();
    await ms.dashboard().waitFor({ state: 'visible', timeout: 10000 });
  });
};

// Open an existing mock server's Settings modal via its sidebar row and the dashboard.
export const openMockServerFromSidebar = async (page: Page, serverName: string) => {
  await test.step(`Open mock server "${serverName}" from the sidebar`, async () => {
    const ms = buildMockServerLocators(page);
    const section = ms.sidebarSection();
    if (!(await section.evaluate((el) => el.classList.contains('expanded')))) {
      await section.locator('.section-header-left').click();
    }
    await section.locator('.section-content').waitFor({ state: 'visible', timeout: 10000 });
    await ms.sidebarItem(serverName).click();
    await ms.dashboard().waitFor({ state: 'visible', timeout: 10000 });
  });
};

export const openMockServerSettings = async (page: Page, serverName: string) => {
  await test.step(`Open settings for mock server "${serverName}"`, async () => {
    const ms = buildMockServerLocators(page);
    await openMockServerFromSidebar(page, serverName);
    await ms.settingsBtn().click();
    await ms.nameInput().waitFor({ state: 'visible', timeout: 10000 });
  });
};

// Create a spec-backed mock server by browsing for the spec file from the create modal.
export const createMockServerFromSpecFile = async (
  page: Page,
  electronApp: ElectronApplication,
  serverName: string,
  specPath: string
) => {
  await test.step(`Create mock server "${serverName}" from spec file ${specPath}`, async () => {
    const ms = buildMockServerLocators(page);
    await openCreateMockServerModal(page);
    await ms.nameInput().fill(serverName);
    await ms.sourceSpecRadio().check();
    await stubOpenDirectoryDialog(electronApp, [specPath]);
    await ms.specBrowseBtn().click();
    await expect(ms.specSelect()).toHaveValue(specPath, { timeout: 10000 });
    await ms.modalSubmit().click();
    await ms.dashboard().waitFor({ state: 'visible', timeout: 10000 });
  });
};

// Delete a mock server through its sidebar row menu and the confirmation modal.
export const deleteMockServerFromSidebar = async (page: Page, serverName: string) => {
  await test.step(`Delete mock server "${serverName}" from the sidebar`, async () => {
    const ms = buildMockServerLocators(page);
    await ms.sidebarItem(serverName).hover();
    await ms.sidebarItemActions(serverName).click();
    await ms.sidebarMenuItem('Delete').click();
    await ms.deleteModalConfirm().click();
    await ms.sidebarItem(serverName).waitFor({ state: 'detached', timeout: 10000 });
  });
};

// Rename a mock response of the open mock server through its editor and save it.
export const renameMockResponse = async (page: Page, currentName: string, newName: string) => {
  await test.step(`Rename mock response "${currentName}" to "${newName}"`, async () => {
    const ms = buildMockServerLocators(page);
    await ms.tabResponses().click();
    await ms.responseOpenBtn(currentName).click();
    await ms.responseEditBtn().click();
    await ms.responseNameInput().fill(newName);
    await ms.responseSaveBtn().click();
    await ms.responseTitle().filter({ hasText: newName }).waitFor({ state: 'visible', timeout: 10000 });
  });
};

// Change a mock server's port through its Settings modal (edit mode shows the port field already).
export const setMockServerPort = async (page: Page, serverName: string, port: number) => {
  await test.step(`Set the port of mock server "${serverName}" to ${port}`, async () => {
    const ms = buildMockServerLocators(page);
    await openMockServerSettings(page, serverName);
    await ms.portInput().fill(String(port));
    await ms.portInput().blur();
    await ms.modalSubmit().click();
    await ms.createModal().waitFor({ state: 'hidden', timeout: 10000 });
  });
};
