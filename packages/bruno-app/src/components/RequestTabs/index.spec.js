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
import { DndProvider } from 'react-dnd';
import { HTML5Backend } from 'react-dnd-html5-backend';
import { ThemeProvider } from 'providers/Theme';
import appReducer from 'providers/ReduxStore/slices/app';
import tabsReducer, { addTab, focusTab, restoreTabBar } from 'providers/ReduxStore/slices/tabs';
import workspacesReducer, { setActiveWorkspace } from 'providers/ReduxStore/slices/workspaces';
import collectionsReducer from 'providers/ReduxStore/slices/collections';
import globalEnvironmentsReducer from 'providers/ReduxStore/slices/global-environments';
import apiSpecReducer from 'providers/ReduxStore/slices/apiSpec';
import openapiSyncReducer from 'providers/ReduxStore/slices/openapi-sync';
import mockServerReducer from 'providers/ReduxStore/slices/mock-server/index';
import chatReducer from 'providers/ReduxStore/slices/chat';
import logsReducer from 'providers/ReduxStore/slices/logs';
import { buildMockResponseEditorItem } from 'utils/mock-server/mock-responses/editor';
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

const buildStore = ({ orders = ORDERS, apiSpecs = [], mockResponseEditors = {} } = {}) => {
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
      workspaces: { activeWorkspaceUid: null, workspaces: [WORKSPACE] },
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
  store.dispatch(setActiveWorkspace(WORKSPACE.uid));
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

  it('renders nothing before the first workspace is on screen', () => {
    const store = configureStore({ reducer: { tabs: tabsReducer, workspaces: workspacesReducer, collections: collectionsReducer, app: appReducer } });

    const { container } = renderTabs(store);

    expect(container).toBeEmptyDOMElement();
  });
});
