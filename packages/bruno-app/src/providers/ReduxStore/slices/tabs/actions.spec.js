jest.mock('nanoid', () => ({
  customAlphabet: () => () => 'generated-uid'
}));

jest.mock('utils/mock-server/is-enabled', () => ({
  isMockServerEnabled: jest.fn(() => true)
}));

import { configureStore } from '@reduxjs/toolkit';
import tabsReducer, { addTab } from 'providers/ReduxStore/slices/tabs';
import workspacesReducer, { setActiveWorkspace } from 'providers/ReduxStore/slices/workspaces';
import { isMockServerEnabled } from 'utils/mock-server/is-enabled';
import { hydrateSnapshotLookups } from 'utils/snapshot';
import { openAppTab, restoreSavedTabBar } from './actions';

const WORKSPACE = { uid: 'ws-1', pathname: '/ws', scratchCollectionUid: 'scratch-1', collections: [{ path: '/collections/demo' }] };
const COLLECTION = { uid: 'col-1', pathname: '/collections/demo', format: 'yml', items: [] };

const buildStore = () => {
  const store = configureStore({
    reducer: {
      tabs: tabsReducer,
      workspaces: workspacesReducer,
      app: (state = { preferences: {}, snapshotHydration: {} }) => state
    },
    preloadedState: { workspaces: { activeWorkspaceUid: null, workspaces: [WORKSPACE] } }
  });
  store.dispatch(setActiveWorkspace(WORKSPACE.uid));
  return store;
};

const tabTypes = (store) => store.getState().tabs.tabs.map((tab) => tab.type);

describe('restoreSavedTabBar', () => {
  const savedTabs = [
    { type: 'variables', accessor: 'type', permanent: true },
    { type: 'mock-server', accessor: 'type::mockServerUid', mockServerUid: 'mock-server-1', name: 'Dog API', permanent: true },
    { type: 'mock-server-dashboard', accessor: 'type::mockServerUid', mockServerUid: 'mock-server-2', permanent: true },
    { type: 'mock-response', accessor: 'type::mockResponseUid', mockServerUid: 'mock-server-1', responseUid: 'mock-response-1', name: 'Get dog', permanent: true }
  ];
  const snapshotLookups = hydrateSnapshotLookups({
    workspaces: [{ pathname: '/ws', collections: ['/collections/demo'] }],
    collections: [{ pathname: '/collections/demo', workspacePathname: '/ws', environment: { collection: '', global: '' }, tabs: savedTabs }]
  });
  const restore = (store) => store.dispatch(restoreSavedTabBar({ workspace: WORKSPACE, scratchCollectionUid: 'scratch-1', collections: [COLLECTION], snapshotLookups }));

  afterEach(() => {
    isMockServerEnabled.mockReturnValue(true);
  });

  it('restores saved mock tabs and drops tab types that are no longer opened', () => {
    const store = buildStore();

    restore(store);

    expect(tabTypes(store)).toEqual(['mock-server', 'mock-server', 'mock-response']);
    expect(store.getState().tabs.hasRestoredSavedTabs).toBe(true);
  });

  it('drops mock tabs when the mock server is off, landing on the workspace overview', () => {
    isMockServerEnabled.mockReturnValue(false);
    const store = buildStore();

    restore(store);

    expect(tabTypes(store)).toEqual(['workspaceOverview']);
  });
});

describe('openAppTab', () => {
  it('opens one Preferences tab for the workspace and remembers the tab it was opened from', () => {
    const store = buildStore();
    store.dispatch(addTab({ uid: 'req-1', collectionUid: 'col-1', type: 'http-request', preview: false }));

    const preferencesTabUid = store.dispatch(openAppTab('preferences'));
    store.dispatch(addTab({ uid: 'req-2', collectionUid: 'col-1', type: 'http-request', preview: false }));
    store.dispatch(openAppTab('preferences'));

    const preferencesTabs = store.getState().tabs.tabs.filter((tab) => tab.type === 'preferences');
    expect(preferencesTabUid).toBe('scratch-1-preferences');
    expect(preferencesTabs).toEqual([expect.objectContaining({ uid: 'scratch-1-preferences', collectionUid: 'scratch-1', tabUidToFocusOnClose: 'req-2' })]);
  });

  it('focuses the workspace Environments tab instead of opening Global Environments next to it', () => {
    const store = buildStore();
    store.dispatch(addTab({ uid: 'scratch-1-environments', collectionUid: 'scratch-1', type: 'workspaceEnvironments' }));

    const focusedTabUid = store.dispatch(openAppTab('global-environment-settings'));

    expect(focusedTabUid).toBe('scratch-1-environments');
    expect(tabTypes(store)).toEqual(['workspaceEnvironments']);
  });

  it('opens nothing before the workspace has its own collection', () => {
    const store = configureStore({
      reducer: { tabs: tabsReducer, workspaces: workspacesReducer },
      preloadedState: { workspaces: { activeWorkspaceUid: 'ws-2', workspaces: [{ uid: 'ws-2' }] } }
    });

    expect(store.dispatch(openAppTab('preferences'))).toBeNull();
    expect(store.getState().tabs.tabs).toEqual([]);
  });
});
