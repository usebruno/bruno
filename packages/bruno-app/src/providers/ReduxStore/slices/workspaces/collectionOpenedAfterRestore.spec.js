jest.mock('nanoid', () => ({
  customAlphabet: () => () => 'mock-uid'
}));

jest.mock('@usebruno/schema', () => ({
  collectionSchema: { validate: () => Promise.resolve() },
  environmentSchema: { validate: () => Promise.resolve() },
  itemSchema: { validate: () => Promise.resolve() }
}));

jest.mock('react-hot-toast', () => ({
  __esModule: true,
  default: { success: jest.fn(), error: jest.fn() },
  success: jest.fn(),
  error: jest.fn()
}));

jest.mock('../collections/actions', () => ({
  mountCollection: jest.fn(() => () => Promise.resolve())
}));

import { configureStore } from '@reduxjs/toolkit';
import workspacesReducer from './index';
import collectionsReducer from '../collections';
import appReducer from '../app';
import tabsReducer from '../tabs';
import { hydrateSnapshotForOpenedCollection } from './actions';

const WORKSPACE_UID = 'workspace-a';
const WORKSPACE_PATH = '/workspaces/team';
const OTHER_WORKSPACE_UID = 'workspace-b';
const COLLECTION_UID = 'collection-a';
const COLLECTION_PATH = '/collections/pets';

const savedEntry = (overrides = {}) => ({
  pathname: COLLECTION_PATH,
  workspacePathname: WORKSPACE_PATH,
  environment: { collection: '', global: '' },
  isOpen: true,
  isMounted: true,
  tabs: [{ type: 'collection-runner', accessor: 'type', permanent: true }],
  activeTab: { accessor: 'type', value: 'collection-runner' },
  ...overrides
});

const createStore = ({ snapshotHydration = null } = {}) => configureStore({
  reducer: {
    workspaces: workspacesReducer,
    collections: collectionsReducer,
    app: appReducer,
    tabs: tabsReducer
  },
  preloadedState: {
    workspaces: {
      activeWorkspaceUid: WORKSPACE_UID,
      workspaces: [
        { uid: WORKSPACE_UID, name: 'Team', pathname: WORKSPACE_PATH, collections: [] },
        { uid: OTHER_WORKSPACE_UID, name: 'Other', pathname: '/workspaces/other', collections: [] }
      ]
    },
    collections: {
      collections: [{
        uid: COLLECTION_UID,
        pathname: COLLECTION_PATH,
        name: 'Pets',
        items: [],
        brunoConfig: { version: '1', name: 'Pets', type: 'collection' },
        mountStatus: 'unmounted'
      }],
      collectionSortOrder: 'default',
      activeConnections: [],
      tempDirectories: {},
      saveTransientRequestModals: []
    },
    app: { snapshotReady: true, snapshotHydration, preferences: {} },
    tabs: { tabs: [], activeTabUid: null, recentlyClosedTabs: [], hasRestoredSavedTabs: true, collectionUidsWithRestoredTabs: [] }
  }
});

const mockSavedSnapshot = (snapshot) => {
  window.ipcRenderer = {
    invoke: jest.fn((channel) => Promise.resolve(channel === 'renderer:snapshot:get' ? snapshot : null)),
    on: jest.fn(() => () => {})
  };
};

const openTabTypes = (store) => store.getState().tabs.tabs.map((tab) => tab.type);

describe('a collection opened after the saved tab bar was restored', () => {
  it('takes ownership of its tabs when nothing was saved for it', async () => {
    mockSavedSnapshot({ collections: [] });
    const store = createStore();

    await store.dispatch(hydrateSnapshotForOpenedCollection(COLLECTION_PATH));

    expect(store.getState().tabs.collectionUidsWithRestoredTabs).toEqual([COLLECTION_UID]);
    expect(openTabTypes(store)).toEqual([]);
  });

  it('merges the tabs saved for it in the active workspace', async () => {
    mockSavedSnapshot({ collections: [savedEntry()] });
    const store = createStore();

    await store.dispatch(hydrateSnapshotForOpenedCollection(COLLECTION_PATH));

    expect(openTabTypes(store)).toEqual(['collection-runner']);
    expect(store.getState().tabs.collectionUidsWithRestoredTabs).toEqual([COLLECTION_UID]);
  });

  it('ignores tabs saved for it in another workspace', async () => {
    mockSavedSnapshot({ collections: [savedEntry({ workspacePathname: '/workspaces/other' })] });
    const store = createStore();

    await store.dispatch(hydrateSnapshotForOpenedCollection(COLLECTION_PATH));

    expect(openTabTypes(store)).toEqual([]);
    expect(store.getState().tabs.collectionUidsWithRestoredTabs).toEqual([COLLECTION_UID]);
  });

  it('ends a hydration session left over from another workspace and still merges', async () => {
    mockSavedSnapshot({ collections: [savedEntry()] });
    const store = createStore({
      snapshotHydration: {
        workspaceUid: OTHER_WORKSPACE_UID,
        pendingCollectionPathnames: [COLLECTION_PATH],
        activeCollectionPathname: null,
        startedAt: 0
      }
    });

    await store.dispatch(hydrateSnapshotForOpenedCollection(COLLECTION_PATH));

    expect(store.getState().app.snapshotHydration.workspaceUid).toBeNull();
    expect(openTabTypes(store)).toEqual(['collection-runner']);
  });
});
