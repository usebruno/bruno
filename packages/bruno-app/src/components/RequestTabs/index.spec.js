jest.mock('nanoid', () => ({ customAlphabet: () => () => 'generated-uid' }));
jest.mock('@usebruno/schema', () => ({
  collectionSchema: { validate: () => Promise.resolve() },
  environmentSchema: { validate: () => Promise.resolve() },
  itemSchema: { validate: () => Promise.resolve() }
}));

import React from 'react';
import { render, screen, fireEvent, within, act } from '@testing-library/react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { DndProvider, useDragDropManager } from 'react-dnd';
import { HTML5Backend } from 'react-dnd-html5-backend';
import { ThemeProvider } from 'providers/Theme';
import appReducer from 'providers/ReduxStore/slices/app';
import tabsReducer, { addTab, focusTab, reorderTabs, restoreTabBar } from 'providers/ReduxStore/slices/tabs';
import workspacesReducer, { setActiveWorkspace } from 'providers/ReduxStore/slices/workspaces';
import collectionsReducer from 'providers/ReduxStore/slices/collections';
import globalEnvironmentsReducer from 'providers/ReduxStore/slices/global-environments';
import apiSpecReducer from 'providers/ReduxStore/slices/apiSpec';
import openapiSyncReducer from 'providers/ReduxStore/slices/openapi-sync';
import mockServerReducer, { upsertMockServerInstance } from 'providers/ReduxStore/slices/mock-server/index';
import chatReducer from 'providers/ReduxStore/slices/chat';
import logsReducer from 'providers/ReduxStore/slices/logs';
import { buildMockResponseEditorItem } from 'utils/mock-server/mock-responses/editor';
import { getWorkspaceTab } from 'utils/tabs';
import RequestTabs from './index';

const request = (uid, name, method, pathname) => ({ uid, name, type: 'http-request', pathname, request: { method, url: '' } });

const ORDERS = {
  uid: 'orders',
  name: 'Orders API',
  pathname: '/cols/orders',
  mountStatus: 'mounted',
  items: [request('get-order', 'Get order', 'GET', '/cols/orders/get-order.bru')]
};
const USERS = {
  uid: 'users',
  name: 'Users API',
  pathname: '/cols/users',
  mountStatus: 'unmounted',
  items: []
};
const WORKSPACE = { uid: 'ws-1', name: 'Team', pathname: '/ws', scratchCollectionUid: 'scratch-1', collections: [{ path: '/cols/orders' }, { path: '/cols/users' }] };

const ORDERS_WITH_EDITED_EXAMPLE = {
  ...ORDERS,
  items: [{
    ...request('get-order', 'Get order', 'GET', '/cols/orders/get-order.bru'),
    examples: [{ uid: 'order-created', name: 'Created', response: { status: 201 } }],
    draft: {
      ...request('get-order', 'Get order', 'GET', '/cols/orders/get-order.bru'),
      examples: [{ uid: 'order-created', name: 'Created', response: { status: 202 } }]
    }
  }]
};
const EDITED_API_SPEC = { uid: 'petstore', name: 'Petstore', filename: 'petstore.yaml', pathname: '/ws/specs/petstore.yaml', raw: 'openapi: 3.0.0', draft: 'openapi: 3.1.0' };
const MOCK_RESPONSE = {
  uid: 'list-users-ok',
  name: 'List users OK',
  request: { url: '/users', method: 'GET' },
  response: { status: 200, statusText: 'OK', headers: [], body: { type: 'json', content: '[]' } },
  rules: { operator: 'AND', conditions: [] }
};

const buildEditedMockResponseEditor = () => {
  const item = buildMockResponseEditorItem(MOCK_RESPONSE);
  item.draft.examples[0].response.status = 404;
  return { item, savedMockResponse: MOCK_RESPONSE, rules: MOCK_RESPONSE.rules };
};

const buildStore = ({ orders = ORDERS, apiSpecs = [], mockResponseEditors = {}, workspace = WORKSPACE } = {}) => {
  const store = configureStore({
    reducer: {
      app: appReducer,
      tabs: tabsReducer,
      workspaces: workspacesReducer,
      collections: collectionsReducer,
      globalEnvironments: globalEnvironmentsReducer,
      apiSpec: apiSpecReducer,
      openapiSync: openapiSyncReducer,
      mockServer: mockServerReducer,
      chat: chatReducer,
      logs: logsReducer
    },
    middleware: (getDefaultMiddleware) => getDefaultMiddleware({ serializableCheck: false, immutableCheck: false }),
    preloadedState: {
      workspaces: { activeWorkspaceUid: null, workspaces: [workspace] },
      collections: {
        collections: [orders, USERS, { uid: 'scratch-1', name: 'Scratch', pathname: '/ws/.scratch', mountStatus: 'mounted', items: [] }],
        collectionSortOrder: 'default',
        activeConnections: [],
        tempDirectories: {},
        saveTransientRequestModals: [],
        mockResponseEditors
      },
      apiSpec: { apiSpecs }
    }
  });
  store.dispatch(setActiveWorkspace(workspace.uid));
  store.dispatch(restoreTabBar({ tabs: [], activeTabUid: null }));
  store.dispatch(addTab({ uid: 'orders', collectionUid: 'orders', type: 'collection-settings', preview: false }));
  store.dispatch(addTab({ uid: 'get-order', collectionUid: 'orders', type: 'http-request', pathname: '/cols/orders/get-order.bru', preview: false }));
  store.dispatch(addTab({ uid: '/cols/users/list.bru', collectionUid: 'users', type: 'http-request', pathname: '/cols/users/list.bru', name: 'List users', savedRequestMethod: 'POST', preview: false }));
  store.dispatch(addTab({ uid: 'get-order', collectionUid: 'orders', type: 'http-request' }));
  return store;
};

const renderTabs = (store) => render(
  <Provider store={store}>
    <ThemeProvider>
      <DndProvider backend={HTML5Backend}>
        <RequestTabs />
      </DndProvider>
    </ThemeProvider>
  </Provider>
);

const visibleTabTexts = () => screen.getAllByTestId('request-tab').map((tab) => tab.textContent.trim());

describe('RequestTabs', () => {
  beforeEach(() => {
    window.ipcRenderer = { invoke: jest.fn(() => Promise.resolve(null)), send: jest.fn(), on: jest.fn(() => () => {}) };
  });

  it('shows the tabs of every collection in All tabs, each labelled by its own collection', () => {
    renderTabs(buildStore());

    expect(visibleTabTexts()).toEqual(['Orders API', 'GETGet order', 'POSTList users']);
  });

  it('shows only the active tab\'s collection in By collection', () => {
    const store = buildStore();
    renderTabs(store);

    fireEvent.click(screen.getByTestId('tab-groups-badge'));
    fireEvent.click(within(screen.getByTestId('tab-groups-menu')).getAllByTestId('tab-collection-row')[0]);

    expect(store.getState().tabs.tabBarView).toBe('byCollection');
    expect(visibleTabTexts()).toEqual(['Orders API', 'GETGet order']);
    expect(screen.getByTestId('tab-groups-badge')).toHaveTextContent('Orders API');
  });

  it('shows the breadcrumb of the active request under the tabs', () => {
    renderTabs(buildStore());

    const breadcrumb = screen.getByTestId('collection-header-breadcrumb');
    expect(within(breadcrumb).getByTestId('workspace-switcher-name')).toHaveTextContent('Orders API');
    expect(within(breadcrumb).getByTestId('collection-header-breadcrumb-item')).toHaveTextContent('Get order');
  });

  it('closes every tab from the switcher\'s All tabs row', async () => {
    const store = buildStore();
    renderTabs(store);

    fireEvent.click(screen.getByTestId('tab-groups-badge'));
    await act(async () => {
      fireEvent.click(screen.getByTestId('tab-all-row-close'));
    });

    expect(store.getState().tabs.tabs).toEqual([]);
    expect(screen.queryAllByTestId('request-tab')).toEqual([]);
  });

  it('marks example, API spec and mock response tabs with unsaved changes in the switcher\'s Open tabs', () => {
    const store = buildStore({
      orders: ORDERS_WITH_EDITED_EXAMPLE,
      apiSpecs: [EDITED_API_SPEC],
      mockResponseEditors: { [MOCK_RESPONSE.uid]: buildEditedMockResponseEditor() }
    });
    store.dispatch(addTab({ uid: 'order-created', collectionUid: 'orders', type: 'response-example', itemUid: 'get-order', pathname: '/cols/orders/get-order.bru', exampleName: 'Created', preview: false }));
    store.dispatch(addTab({ uid: 'petstore-tab', collectionUid: 'scratch-1', type: 'api-spec', apiSpecPathname: EDITED_API_SPEC.pathname, tabName: EDITED_API_SPEC.filename, preview: false }));
    store.dispatch(addTab({ uid: MOCK_RESPONSE.uid, collectionUid: 'scratch-1', type: 'mock-response', mockServerUid: 'mock-1', responseName: MOCK_RESPONSE.name, tabName: MOCK_RESPONSE.name, preview: false }));
    renderTabs(store);

    fireEvent.click(screen.getByTestId('tab-groups-badge'));
    fireEvent.click(screen.getByTestId('tab-groups-open-tabs-toggle'));

    const openTabRows = within(screen.getByTestId('tab-groups-menu')).getAllByTestId('tab-groups-open-tab');
    const showsUnsavedDot = (tabType) => within(openTabRows.find((row) => row.dataset.tabType === tabType)).queryByTestId('tab-groups-open-tab-draft') !== null;
    expect(showsUnsavedDot('response-example')).toBe(true);
    expect(showsUnsavedDot('api-spec')).toBe(true);
    expect(showsUnsavedDot('mock-response')).toBe(true);
    expect(showsUnsavedDot('http-request')).toBe(false);
  });

  it('shows an example tab of a collection that is not loaded yet by its name, not as Not Found', () => {
    const store = buildStore();
    store.dispatch(addTab({ uid: '/cols/users/list.bru::0', collectionUid: 'users', type: 'response-example', itemUid: '/cols/users/list.bru', pathname: '/cols/users/list.bru', exampleName: 'Created', preview: false }));
    store.dispatch(focusTab({ uid: 'get-order' }));
    renderTabs(store);

    expect(visibleTabTexts()).toEqual(['Orders API', 'GETGet order', 'POSTList users', 'Created']);
  });

  it('marks an example tab restored before its collection loaded when its example has unsaved changes', () => {
    const store = buildStore({ orders: ORDERS_WITH_EDITED_EXAMPLE });
    store.dispatch(addTab({ uid: 'order-created', collectionUid: 'orders', type: 'response-example', itemUid: '/cols/orders/get-order.bru', pathname: '/cols/orders/get-order.bru', exampleName: 'Created', preview: false }));
    renderTabs(store);

    fireEvent.click(screen.getByTestId('tab-groups-badge'));
    fireEvent.click(screen.getByTestId('tab-groups-open-tabs-toggle'));

    const exampleRow = within(screen.getByTestId('tab-groups-menu')).getAllByTestId('tab-groups-open-tab').find((row) => row.dataset.tabType === 'response-example');
    expect(within(exampleRow).getByTestId('tab-groups-open-tab-draft')).toBeInTheDocument();
  });

  it('puts the caret in the switcher\'s search box when the switcher opens', async () => {
    renderTabs(buildStore());

    await act(async () => {
      fireEvent.click(screen.getByTestId('tab-groups-badge'));
    });

    expect(screen.getByTestId('tab-groups-search')).toHaveFocus();
  });

  it('keeps the highlighted search result in view while the arrow keys move the highlight', async () => {
    const scrolledElements = [];
    Element.prototype.scrollIntoView = function scrollIntoView() {
      scrolledElements.push(this);
    };
    try {
      renderTabs(buildStore());
      await act(async () => {
        fireEvent.click(screen.getByTestId('tab-groups-badge'));
      });
      const search = screen.getByTestId('tab-groups-search');
      fireEvent.change(search, { target: { value: 'o' } });

      fireEvent.keyDown(search, { key: 'ArrowUp' });

      const resultRows = within(screen.getByTestId('tab-groups-menu')).getAllByTestId('tab-groups-open-tab');
      const lastResultRow = resultRows[resultRows.length - 1];
      expect(resultRows.length).toBeGreaterThan(1);
      expect(lastResultRow).toHaveClass('highlighted');
      expect(scrolledElements).toContain(lastResultRow);
    } finally {
      delete Element.prototype.scrollIntoView;
    }
  });

  it('asks before closing a mock response with unsaved edits from the switcher, and hides the switcher', async () => {
    const store = buildStore({ mockResponseEditors: { [MOCK_RESPONSE.uid]: buildEditedMockResponseEditor() } });
    store.dispatch(addTab({ uid: MOCK_RESPONSE.uid, collectionUid: 'scratch-1', type: 'mock-response', mockServerUid: 'mock-1', responseName: MOCK_RESPONSE.name, tabName: MOCK_RESPONSE.name, preview: false }));
    renderTabs(store);

    fireEvent.click(screen.getByTestId('tab-groups-badge'));
    fireEvent.click(screen.getByTestId('tab-groups-open-tabs-toggle'));
    const mockResponseRow = within(screen.getByTestId('tab-groups-menu')).getAllByTestId('tab-groups-open-tab').find((row) => row.dataset.tabType === 'mock-response');
    await act(async () => {
      fireEvent.click(within(mockResponseRow).getByTestId('tab-groups-open-tab-close'));
    });

    expect(screen.queryByTestId('tab-groups-menu')).not.toBeInTheDocument();
    expect(within(screen.getByTestId('unsaved-items-list')).getByText(`Mock Response: ${MOCK_RESPONSE.name}`)).toBeInTheDocument();
    expect(store.getState().tabs.tabs.map((tab) => tab.uid)).toContain(MOCK_RESPONSE.uid);
    expect(store.getState().collections.mockResponseEditors[MOCK_RESPONSE.uid]).toBeDefined();
  });

  it('scrolls to the active tab when it is moved, but not while a tab is being dragged', () => {
    const scrolledElements = [];
    Element.prototype.scrollIntoView = function scrollIntoView() {
      scrolledElements.push(this);
    };
    const requestAnimationFrameSpy = jest.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      callback();
      return 1;
    });
    let dragDropManager;
    const CaptureDragDropManager = () => {
      dragDropManager = useDragDropManager();
      return null;
    };
    try {
      const store = buildStore();
      render(
        <Provider store={store}>
          <ThemeProvider>
            <DndProvider backend={HTML5Backend}>
              <CaptureDragDropManager />
              <RequestTabs />
            </DndProvider>
          </ThemeProvider>
        </Provider>
      );
      const activeTabElement = () => document.querySelector('.request-tab.active');

      scrolledElements.length = 0;
      const isDraggingSpy = jest.spyOn(dragDropManager.getMonitor(), 'isDragging').mockReturnValue(true);
      act(() => {
        store.dispatch(reorderTabs({ sourceUid: '/cols/users/list.bru', targetUid: 'orders' }));
      });
      expect(scrolledElements).not.toContain(activeTabElement());

      isDraggingSpy.mockReturnValue(false);
      act(() => {
        store.dispatch(reorderTabs({ sourceUid: 'get-order', targetUid: 'orders' }));
      });
      expect(scrolledElements).toContain(activeTabElement());
    } finally {
      requestAnimationFrameSpy.mockRestore();
      delete Element.prototype.scrollIntoView;
    }
  });

  it('renders nothing before the first workspace is on screen', () => {
    const store = configureStore({ reducer: { tabs: tabsReducer, workspaces: workspacesReducer, collections: collectionsReducer, app: appReducer } });

    const { container } = renderTabs(store);

    expect(container).toBeEmptyDOMElement();
  });
});

describe('RequestTabs page header', () => {
  const PETSTORE_SPEC = { uid: 'petstore', name: 'Petstore', filename: 'petstore.yaml', pathname: '/ws/specs/petstore.yaml', raw: 'openapi: 3.0.0' };
  const USERS_MOCK = { uid: 'users-mock', name: 'Users mock', workspaceUid: 'ws-1', sourceType: 'spec', port: 4010 };

  const headerActions = () => screen.getByTestId('collection-header-actions');
  const openMenu = async (trigger) => {
    await act(async () => {
      fireEvent.click(trigger);
    });
  };
  const menuItemIds = (menuTestId) => within(screen.getByTestId(`${menuTestId}-dropdown`)).getAllByRole('menuitem').map((item) => item.dataset.itemId);

  const buildStoreWithUsersMock = (options) => {
    const store = buildStore(options);
    store.dispatch(upsertMockServerInstance({ workspaceUid: WORKSPACE.uid, instance: USERS_MOCK }));
    return store;
  };

  beforeEach(() => {
    window.ipcRenderer = { invoke: jest.fn(() => Promise.resolve(null)), send: jest.fn(), on: jest.fn(() => () => {}) };
  });

  it('shows the collection tools, its menu and the environment picker on a collection page', () => {
    renderTabs(buildStore());

    expect(within(headerActions()).getByTestId('runner')).toBeInTheDocument();
    expect(within(headerActions()).getByTestId('more-actions')).toBeInTheDocument();
    expect(within(headerActions()).getByTestId('environment-selector-trigger')).toBeInTheDocument();
    expect(within(headerActions()).queryByTestId('workspace-actions-trigger')).not.toBeInTheDocument();
  });

  it('shows the workspace menu and the environment picker on a workspace page', async () => {
    const store = buildStore();
    store.dispatch(addTab(getWorkspaceTab('scratch-1', 'workspaceOverview')));
    renderTabs(store);

    await openMenu(within(headerActions()).getByTestId('workspace-actions-trigger'));

    expect(menuItemIds('workspace-actions')).toEqual(['overview', 'rename', 'reveal', 'terminal', 'export']);
    expect(within(headerActions()).getByTestId('environment-selector-trigger')).toBeInTheDocument();
    expect(within(headerActions()).queryByTestId('runner')).not.toBeInTheDocument();
  });

  it('has no workspace menu in the default workspace', () => {
    const store = buildStore({ workspace: { ...WORKSPACE, type: 'default' } });
    store.dispatch(addTab(getWorkspaceTab('scratch-1', 'workspaceOverview')));
    renderTabs(store);

    expect(within(headerActions()).queryByTestId('workspace-actions-trigger')).not.toBeInTheDocument();
    expect(within(headerActions()).getByTestId('environment-selector-trigger')).toBeInTheDocument();
  });

  it('shows only the environment picker on Global Environments', () => {
    const store = buildStore();
    store.dispatch(addTab(getWorkspaceTab('scratch-1', 'workspaceEnvironments')));
    renderTabs(store);

    expect(within(headerActions()).getByTestId('environment-selector-trigger')).toBeInTheDocument();
    expect(within(headerActions()).queryByRole('button', { name: 'More actions' })).not.toBeInTheDocument();
  });

  it('shows the API spec\'s own menu and the environment picker on an API spec', async () => {
    const store = buildStore({ apiSpecs: [PETSTORE_SPEC] });
    store.dispatch(addTab({ uid: 'petstore-tab', collectionUid: 'scratch-1', type: 'api-spec', apiSpecPathname: PETSTORE_SPEC.pathname, tabName: PETSTORE_SPEC.filename, preview: false }));
    renderTabs(store);

    await openMenu(within(headerActions()).getByTestId('api-spec-header-menu'));

    expect(menuItemIds('api-spec-header-menu')).toEqual(expect.arrayContaining(['generate-collection', 'clone', 'rename', 'reveal', 'remove', 'delete']));
    expect(within(headerActions()).getByTestId('environment-selector-trigger')).toBeInTheDocument();
    expect(within(headerActions()).queryByTestId('workspace-actions-trigger')).not.toBeInTheDocument();
  });

  it('opens the API spec\'s dialogs from its header menu', async () => {
    const store = buildStore({ apiSpecs: [PETSTORE_SPEC] });
    store.dispatch(addTab({ uid: 'petstore-tab', collectionUid: 'scratch-1', type: 'api-spec', apiSpecPathname: PETSTORE_SPEC.pathname, tabName: PETSTORE_SPEC.filename, preview: false }));
    renderTabs(store);

    await openMenu(within(headerActions()).getByTestId('api-spec-header-menu'));
    fireEvent.click(screen.getByTestId('api-spec-header-menu-rename'));

    expect(screen.getByDisplayValue('Petstore')).toBeInTheDocument();
  });

  it('shows the mock server\'s own menu on its dashboard', async () => {
    const store = buildStoreWithUsersMock();
    store.dispatch(addTab({ uid: USERS_MOCK.uid, collectionUid: 'scratch-1', mockServerUid: USERS_MOCK.uid, tabName: USERS_MOCK.name, type: 'mock-server' }));
    renderTabs(store);

    await openMenu(within(headerActions()).getByTestId('mock-server-header-menu'));

    expect(menuItemIds('mock-server-header-menu')).toEqual(['start', 'rename', 'clone', 'settings', 'delete']);
    expect(within(headerActions()).getByTestId('environment-selector-trigger')).toBeInTheDocument();
    expect(within(headerActions()).queryByTestId('workspace-actions-trigger')).not.toBeInTheDocument();
  });

  it('reads workspace, mock server and route on a mock route, and the server opens its dashboard', async () => {
    const store = buildStoreWithUsersMock();
    store.dispatch(addTab({ uid: MOCK_RESPONSE.uid, collectionUid: 'scratch-1', type: 'mock-response', mockServerUid: USERS_MOCK.uid, responseName: MOCK_RESPONSE.name, tabName: MOCK_RESPONSE.name, preview: false }));
    renderTabs(store);

    const breadcrumb = screen.getByTestId('collection-header-breadcrumb');
    const server = within(breadcrumb).getByTestId('collection-header-breadcrumb-folder');
    expect(within(breadcrumb).getByTestId('workspace-switcher-name')).toHaveTextContent('Team');
    expect(server.tagName).toBe('BUTTON');
    expect(server).toHaveTextContent('Users mock');
    expect(server).toHaveAttribute('title', 'Open Users mock');
    expect(within(breadcrumb).getByTestId('collection-header-breadcrumb-item')).toHaveTextContent('List users OK');
    expect(within(headerActions()).getByTestId('mock-server-header-menu')).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(server);
    });

    const { tabs, activeTabUid } = store.getState().tabs;
    expect(activeTabUid).toBe(USERS_MOCK.uid);
    expect(tabs.find((tab) => tab.uid === USERS_MOCK.uid)).toEqual(expect.objectContaining({ type: 'mock-server', mockServerUid: USERS_MOCK.uid }));
  });

  it('shows no header on Preferences', () => {
    const store = buildStore();
    store.dispatch(addTab(getWorkspaceTab('scratch-1', 'preferences')));
    renderTabs(store);

    expect(screen.queryByTestId('collection-header')).not.toBeInTheDocument();
  });
});
