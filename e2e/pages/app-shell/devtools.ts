import { Locator, Page, test } from '../../playwright';
import { escapeRegExp } from '../../utils/helpers';
import { sendRequest } from '../request/send';
import { openRequest } from '../sidebar/collection-tree';
import { readLastHopRequestHeaderLines, readRequestHops } from './network-log';

const NETWORK_COLUMNS = ['method', 'status', 'domain', 'path', 'time', 'duration', 'size'] as const;
type NetworkColumn = (typeof NETWORK_COLUMNS)[number];
type SortDirection = 'asc' | 'desc';
const SORT_DIRECTION_LABELS: Record<SortDirection, string> = { asc: 'ascending', desc: 'descending' };
type NetworkRequest = { name: string; expectedStatus?: number };

const SUBPIXEL_TOLERANCE_PX = 0.5;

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

  const networkRows = () => page.getByTestId('network-request-row');
  const networkRowCells = (column: NetworkColumn) => page.getByTestId(`network-row-${column}`);
  const networkHeader = (column: NetworkColumn) => page.getByTestId(`network-header-${column}`);
  const filterMenu = () => page.getByTestId('filter-dropdown-menu');
  const filterOption = (name: string) => page.getByTestId(`filter-option-${name}`);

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
    networkRows,
    networkEmptyMessage: () => page.getByTestId('network-empty-message'),
    filterDropdown: () => page.getByTestId('filter-dropdown-trigger'),
    systemResources: () => page.getByTestId('system-resources'),
    terminalSessionsHeader: () => page.getByTestId('terminal-sessions-header'),
    newTerminalSession: () => page.getByTestId('new-terminal-session'),
    networkRowMethod: (row: Locator) => row.getByTestId('network-row-method'),
    networkRowStatus: (row: Locator) => row.getByTestId('network-row-status'),
    networkRowDomain: (row: Locator) => row.getByTestId('network-row-domain'),
    networkRowPath: (row: Locator) => row.getByTestId('network-row-path'),
    networkRowCells,
    networkRowByPath: (path: string) =>
      networkRows().filter({
        has: networkRowCells('path').filter({ hasText: new RegExp(`^${escapeRegExp(path)}$`) })
      }),
    networkRequestsList: () => page.getByTestId('network-requests-list'),
    networkHeaders: () => page.getByTestId(/^network-header-/),
    networkHeader,
    networkSortIcon: (column: NetworkColumn, direction: SortDirection) =>
      networkHeader(column).getByTestId(`sort-icon-${direction}`),
    clearNetworkRequestsButton: () => page.getByTestId('clear-network-requests'),
    filterMenu,
    filterToggleAll: () => page.getByTestId('filter-toggle-all'),
    filterOption,
    filterCheckbox: (name: string) => filterOption(name).getByRole('checkbox'),
    filterCheckboxes: () => filterMenu().getByRole('checkbox'),
    closeButton: () => page.getByTitle('Close console'),
    detailsPanel: () => page.getByTestId('details-panel'),
    detailsPanelDragHandle: () => page.getByTestId('details-panel-drag-handle'),
    requestDetailsUrl: () => page.getByTestId('request-details-url'),
    requestDetailsMethod: () => page.getByTestId('request-details-method'),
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

export const openNetworkTab = async (page: Page) => {
  await test.step('Open DevTools and switch to the Network tab', async () => {
    await openDevTools(page);
    const devtools = buildDevToolsLocators(page);
    await devtools.networkTab().click();
    await devtools.clearNetworkRequestsButton().waitFor({ state: 'visible' });
  });
};

const clearNetworkRequests = async (page: Page) => {
  await test.step('Clear all network requests', async () => {
    const devtools = buildDevToolsLocators(page);
    await devtools.clearNetworkRequestsButton().click();
    await devtools.networkEmptyMessage().waitFor({ state: 'visible' });
  });
};

export const sendRequestsToClearedNetworkTab = async (page: Page, collectionName: string, requests: NetworkRequest[]) => {
  await test.step(`Send ${requests.length} "${collectionName}" requests into a cleared Network tab`, async () => {
    await openNetworkTab(page);
    await clearNetworkRequests(page);

    for (const { name, expectedStatus = 200 } of requests) {
      await openRequest(page, collectionName, name);
      await sendRequest(page, expectedStatus);
    }
  });
};

export const sortNetworkColumn = async (page: Page, column: NetworkColumn, direction: SortDirection) => {
  await test.step(`Sort the Network "${column}" column in ${SORT_DIRECTION_LABELS[direction]} order`, async () => {
    const devtools = buildDevToolsLocators(page);
    const header = devtools.networkHeader(column);
    const sortIcon = (sortDirection: SortDirection) => devtools.networkSortIcon(column, sortDirection);
    await header.waitFor({ state: 'visible' });

    // The sort is persisted across sessions, and a header click cycles asc → desc → unsorted.
    if (await sortIcon(direction).isVisible()) return;

    if (await sortIcon('desc').isVisible()) {
      await header.click();
      await sortIcon('desc').waitFor({ state: 'hidden' });
    }

    if (!(await sortIcon('asc').isVisible())) {
      await header.click();
      await sortIcon('asc').waitFor({ state: 'visible' });
    }

    if (direction === 'desc') {
      await header.click();
      await sortIcon('desc').waitFor({ state: 'visible' });
    }
  });
};

export const openNetworkMethodFilter = async (page: Page) => {
  await test.step('Open the "Filter by Method" dropdown', async () => {
    const devtools = buildDevToolsLocators(page);
    await devtools.filterDropdown().click();
    await devtools.filterMenu().waitFor({ state: 'visible' });
  });
};

export const showAllNetworkMethods = async (page: Page) => {
  await test.step('Show requests of every method in the Network tab', async () => {
    const devtools = buildDevToolsLocators(page);
    if (!(await devtools.filterMenu().isVisible())) await openNetworkMethodFilter(page);

    for (const checkbox of await devtools.filterCheckboxes().all()) {
      await checkbox.check();
    }
  });
};

export const resizeRequestDetailsPanel = async (page: Page, width: number) => {
  await test.step(`Drag the Request Details pane to ${width}px wide`, async () => {
    const devtools = buildDevToolsLocators(page);
    const panel = await devtools.detailsPanel().boundingBox();
    const handle = await devtools.detailsPanelDragHandle().boundingBox();
    if (!panel || !handle) throw new Error('The Request Details pane is not open');

    const startX = Math.round(handle.x + handle.width / 2);
    const y = handle.y + handle.height / 2;

    await page.mouse.move(startX, y);
    await page.mouse.down();
    await page.mouse.move(startX - (width - panel.width), y, { steps: 5 });
    await page.mouse.up();
  });
};

export const readNetworkCellsOutOfBounds = (page: Page) =>
  test.step('Read the Network cells that fall outside their column', async () => {
    const devtools = buildDevToolsLocators(page);
    const cellsOutOfBounds: string[] = [];

    const list = await devtools.networkRequestsList().evaluate((node) => {
      const left = node.getBoundingClientRect().left + node.clientLeft;
      return { left, right: left + node.clientWidth };
    });

    for (const column of NETWORK_COLUMNS) {
      const header = await devtools.networkHeader(column).boundingBox();
      if (!header) throw new Error(`The Network "${column}" column header is not rendered`);

      const cells = await devtools.networkRowCells(column).evaluateAll((nodes) =>
        nodes.map((node) => {
          const { left, right: cellRight } = node.getBoundingClientRect();
          const clipsText = getComputedStyle(node).overflowX !== 'visible';
          const right = clipsText ? cellRight : Math.max(cellRight, left + node.scrollWidth);
          return { left, right };
        })
      );

      cells.forEach(({ left, right }, rowIndex) => {
        if (left < header.x - SUBPIXEL_TOLERANCE_PX || right > header.x + header.width + SUBPIXEL_TOLERANCE_PX) {
          cellsOutOfBounds.push(`${column} cell of row ${rowIndex} is outside its header`);
        } else if (left < list.left - SUBPIXEL_TOLERANCE_PX || right > list.right + SUBPIXEL_TOLERANCE_PX) {
          cellsOutOfBounds.push(`${column} cell of row ${rowIndex} is outside the visible list`);
        }
      });
    }

    return cellsOutOfBounds;
  });

export const openNetworkRequestDetails = async (page: Page) => {
  await test.step('Open DevTools → Network and open the request details', async () => {
    await openNetworkTab(page);
    const devtools = buildDevToolsLocators(page);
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
