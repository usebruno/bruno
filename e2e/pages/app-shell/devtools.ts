import { Locator, Page, test } from '../../playwright';
import { escapeRegExp } from '../../utils/helpers';
import { readLastHopRequestHeaderLines, readRequestHops } from './network-log';

export const buildDevToolsLocators = (page: Page) => {
  const reqHeaderRows = () =>
    page.getByTestId('request-details-request-headers').getByTestId('request-details-header-row');
  const reqHeaderRow = (name: string) =>
    reqHeaderRows().filter({
      has: page.getByTestId('request-details-header-name').filter({ hasText: new RegExp(`^${escapeRegExp(name)}$`, 'i') })
    });
  const reqHeaderNames = () =>
    page.getByTestId('request-details-request-headers').getByTestId('request-details-header-name');
  const reqHeaderValues = () =>
    page.getByTestId('request-details-request-headers').getByTestId('request-details-header-value');

  const reqHeaderLines = async () => {
    const [names, values] = await Promise.all([reqHeaderNames().allTextContents(), reqHeaderValues().allTextContents()]);
    return names.map((name, i) => `${name.trim()}: ${(values[i] ?? '').trim()}`);
  };

  const terminalSessionByName = (name: string) =>
    page.getByTestId(/^session-list-\d+$/).filter({ has: page.getByText(name, { exact: true }) });

  return {
    trigger: () => page.locator('button[data-trigger="dev-tools"]'),
    header: () => page.getByTestId('console-header'),
    consoleTab: () => page.getByTestId('console-tab-btn'),
    logEntry: (text: string) => page.getByTestId('console-log-entry').filter({ hasText: text }),
    networkTab: () => page.getByTestId('network-tab'),
    performanceTab: () => page.getByTestId('performance-tab'),
    terminalTab: () => page.getByTestId('terminal-tab'),
    networkRows: () => page.getByTestId('network-request-row'),
    networkEmptyMessage: () => page.getByTestId('network-empty-message'),
    filterDropdown: () => page.getByTestId('filter-dropdown-trigger'),
    systemResources: () => page.getByTestId('system-resources'),
    terminalSessionsHeader: () => page.getByTestId('terminal-sessions-header'),
    newTerminalSession: () => page.getByTestId('new-terminal-session'),
    networkRowMethod: (row: Locator) => row.getByTestId('network-row-method'),
    networkRowStatus: (row: Locator) => row.getByTestId('network-row-status'),
    networkRowDomain: (row: Locator) => row.getByTestId('network-row-domain'),
    networkRowPath: (row: Locator) => row.getByTestId('network-row-path'),
    closeButton: () => page.getByTitle('Close console'),
    detailsPanel: () => page.getByTestId('details-panel'),
    requestDetailsTab: () => page.getByTestId('request-details-tab'),
    networkDetailsTab: () => page.getByTestId('network-details-tab'),
    requestHeadersTable: () => page.getByTestId('request-details-request-headers'),
    requestHeaders: {
      rows: reqHeaderRows,
      row: reqHeaderRow,
      headerLines: reqHeaderLines,
      value: (name: string) => reqHeaderRow(name).getByTestId('request-details-header-value')
    },
    lastHopRequestHeaderLines: () => readLastHopRequestHeaderLines(page.getByTestId('details-panel')),
    requestHops: () => readRequestHops(page.getByTestId('details-panel')),
    terminalSession: (index: number) => page.getByTestId(`session-list-${index}`),
    terminalSessionByName,
    terminalSessionCloseButton: (name: string) => terminalSessionByName(name).getByTestId(/^session-close-\d+$/),
    terminalSessionPath: () => page.getByTestId(/^terminal-session-path-.*-tooltip$/)
  };
};

export const showTerminalSessionPath = async (page: Page, sessionName: string) => {
  await test.step(`Hover terminal session "${sessionName}" to show its path`, async () => {
    const devtools = buildDevToolsLocators(page);
    await devtools.terminalSessionByName(sessionName).hover();
    await devtools.terminalSessionPath().waitFor({ state: 'visible' });
  });
};

export const closeTerminalSession = async (page: Page, sessionName: string) => {
  await test.step(`Close terminal session "${sessionName}"`, async () => {
    const devtools = buildDevToolsLocators(page);
    const session = devtools.terminalSessionByName(sessionName);
    await session.hover();
    await devtools.terminalSessionCloseButton(sessionName).click();
    await session.waitFor({ state: 'detached' });
  });
};

export const openDevTools = async (page: Page) => {
  await test.step('Open DevTools', async () => {
    const devtools = buildDevToolsLocators(page);
    await devtools.trigger().click();
    await devtools.header().waitFor({ state: 'visible' });
  });
};

export const openNetworkRequestDetails = async (page: Page) => {
  await test.step('Open DevTools → Network and open the request details', async () => {
    const devtools = buildDevToolsLocators(page);
    await devtools.trigger().click();
    await devtools.header().waitFor({ state: 'visible' });

    await devtools.networkTab().click();
    const row = devtools.networkRows().last();
    await row.waitFor({ state: 'visible' });
    await row.click();

    await devtools.detailsPanel().waitFor({ state: 'visible' });
    /** Already the default sub-tab, clicked so the Request Headers table is guaranteed active. */
    await devtools.requestDetailsTab().click();

    /** The details panel scrolls on its own, so the table can start below the fold. */
    const table = devtools.requestHeadersTable();
    await table.waitFor({ state: 'attached' });
    await table.scrollIntoViewIfNeeded();
  });
};

/** Left open, the streaming network log races collection-dropdown clicks during teardown. */
export const closeDevToolsConsole = async (page: Page) => {
  const closeButton = buildDevToolsLocators(page).closeButton();
  if (await closeButton.isVisible().catch(() => false)) {
    await closeButton.click();
    await closeButton.waitFor({ state: 'hidden' }).catch(() => {});
  }
};
