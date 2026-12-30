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
  createCollection: jest.fn(() => () => Promise.resolve()),
  openMultipleCollections: jest.fn(() => () => Promise.resolve({ opened: [], failed: [], invalid: [] })),
  openScratchCollectionEvent: jest.fn(() => () => Promise.resolve()),
  mountCollection: jest.fn(() => () => Promise.resolve()),
  hydrateCollectionWithUiStateSnapshot: jest.fn(() => () => Promise.resolve())
}));

jest.mock('utils/mock-server/mock-server-instances', () => ({
  hydrateMockServerInstances: jest.fn(() => () => Promise.resolve())
}));

import { configureStore } from '@reduxjs/toolkit';
import workspacesReducer from './index';
import collectionsReducer from '../collections';
import chatReducer from '../chat';
import appReducer from '../app';
import tabsReducer from '../tabs';
import apiSpecReducer from '../apiSpec';
import globalEnvironmentsReducer from '../global-environments';
import { getApiSpecTabUid } from 'utils/api-specs';

const WORKSPACE_UID = 'workspace-a';
const SCRATCH_UID = 'scratch-a';
const WORKSPACE_PATH = '/workspaces/team';
const PETSTORE = `${WORKSPACE_PATH}/petstore.yaml`;
const ORDERS = `${WORKSPACE_PATH}/orders.yaml`;

let workspaceApiSpecPaths = [];

const snapshotWith = ({ apiSpecTabs = [], activeApiSpecTabPathname = null, workspaceTabs }) => ({
  version: '0.0.1',
  activeWorkspacePath: WORKSPACE_PATH,
  extras: { devTools: { open: false, activeTab: '', tabs: {} } },
  workspaces: [
    {
      pathname: WORKSPACE_PATH,
      environment: '',
      lastActiveCollectionPathname: null,
      activeWorkspaceTabType: null,
      sorting: 'default',
      apiSpecTabs,
      activeApiSpecTabPathname,
      ...(workspaceTabs ? { workspaceTabs } : {}),
      collections: []
    }
  ],
  collections: []
});

const snapshotFromOlderVersion = () => {
  const older = snapshotWith({});
  delete older.workspaces[0].apiSpecTabs;
  delete older.workspaces[0].activeApiSpecTabPathname;
  return older;
};

let snapshot = snapshotWith({});

const mockIpcInvoke = (channel) => {
  if (channel === 'renderer:snapshot:get') return Promise.resolve(snapshot);
  if (channel === 'renderer:get-global-environments') {
    return Promise.resolve({ globalEnvironments: [], activeGlobalEnvironmentUid: null });
  }
  if (channel === 'renderer:load-workspace-apispecs') {
    return Promise.resolve(workspaceApiSpecPaths.map((specPath) => ({ path: specPath })));
  }
  if (channel === 'renderer:load-workspace-collections') return Promise.resolve([]);
  if (channel === 'renderer:load-unopenable-workspace-collections') return Promise.resolve([]);
  return Promise.resolve(null);
};

const createStore = () =>
  configureStore({
    reducer: {
      workspaces: workspacesReducer,
      collections: collectionsReducer,
      chat: chatReducer,
      app: appReducer,
      tabs: tabsReducer,
      apiSpec: apiSpecReducer,
      globalEnvironments: globalEnvironmentsReducer
    },
    preloadedState: {
      workspaces: {
        activeWorkspaceUid: null,
        workspaces: [
          {
            uid: WORKSPACE_UID,
            name: 'Team',
            pathname: WORKSPACE_PATH,
            collections: [],
            scratchCollectionUid: SCRATCH_UID
          }
        ]
      },
      collections: {
        collections: [
          {
            uid: SCRATCH_UID,
            pathname: `${WORKSPACE_PATH}/.scratch`,
            name: 'Scratch',
            items: [],
            brunoConfig: { version: '1', name: 'Scratch', type: 'collection' },
            mountStatus: 'mounted'
          }
        ],
        collectionSortOrder: 'default',
        activeConnections: [],
        tempDirectories: {},
        saveTransientRequestModals: []
      },
      chat: { isOpen: false, chats: {} },
      app: {
        snapshotReady: true,
        snapshotHydration: {
          workspaceUid: null,
          pendingCollectionPathnames: [],
          activeCollectionPathname: null,
          startedAt: null
        },
        preferences: { cache: { file: { enabled: false } } }
      },
      tabs: { tabs: [], activeTabUid: null, recentlyClosedTabs: [] },
      apiSpec: { apiSpecs: [] },
      globalEnvironments: {
        globalEnvironments: [],
        activeGlobalEnvironmentUid: null,
        globalEnvironmentDraft: null,
        _scriptGlobalEnvBaseline: null
      }
    }
  });

const specTabPaths = (store) =>
  store.getState().tabs.tabs.filter((tab) => tab.type === 'api-spec').map((tab) => tab.apiSpecPathname);

const activeTabType = (store) => {
  const { tabs, activeTabUid } = store.getState().tabs;
  return tabs.find((tab) => tab.uid === activeTabUid)?.type;
};

describe('reopening API spec tabs when a workspace is opened', () => {
  let switchWorkspace;

  beforeAll(async () => {
    window.ipcRenderer = { invoke: jest.fn(mockIpcInvoke) };
    ({ switchWorkspace } = await import('./actions'));
  });

  it('reopens the specs that were open last time', async () => {
    workspaceApiSpecPaths = [PETSTORE, ORDERS];
    snapshot = snapshotWith({ apiSpecTabs: [PETSTORE, ORDERS] });
    const store = createStore();

    await store.dispatch(switchWorkspace(WORKSPACE_UID));

    expect(specTabPaths(store)).toEqual([PETSTORE, ORDERS]);
  });

  it('leaves the spec the user was reading on when the workspace is reopened', async () => {
    workspaceApiSpecPaths = [PETSTORE, ORDERS];
    snapshot = snapshotWith({ apiSpecTabs: [PETSTORE, ORDERS], activeApiSpecTabPathname: ORDERS });
    const store = createStore();

    await store.dispatch(switchWorkspace(WORKSPACE_UID));

    expect(store.getState().tabs.activeTabUid).toBe(getApiSpecTabUid(SCRATCH_UID, ORDERS));
  });

  it('skips a spec that is no longer part of the workspace, rather than reopening a tab with nothing behind it', async () => {
    workspaceApiSpecPaths = [PETSTORE];
    snapshot = snapshotWith({ apiSpecTabs: [PETSTORE, ORDERS] });
    const store = createStore();

    await store.dispatch(switchWorkspace(WORKSPACE_UID));

    expect(specTabPaths(store)).toEqual([PETSTORE]);
  });

  it('focuses a restored tab, without adding the overview, when the spec that was active is gone', async () => {
    workspaceApiSpecPaths = [PETSTORE];
    snapshot = snapshotWith({ apiSpecTabs: [PETSTORE, ORDERS], activeApiSpecTabPathname: ORDERS });
    const store = createStore();

    await store.dispatch(switchWorkspace(WORKSPACE_UID));

    expect(activeTabType(store)).toBe('api-spec');
    expect(store.getState().tabs.tabs.map((tab) => tab.type)).not.toContain('workspaceOverview');
  });

  it('opens no spec tabs when the workspace has none saved', async () => {
    workspaceApiSpecPaths = [PETSTORE];
    snapshot = snapshotWith({});
    const store = createStore();

    await store.dispatch(switchWorkspace(WORKSPACE_UID));

    expect(specTabPaths(store)).toEqual([]);
    expect(activeTabType(store)).toBe('workspaceOverview');
  });

  it('opens a workspace that was saved before Bruno started remembering spec tabs', async () => {
    workspaceApiSpecPaths = [PETSTORE];
    snapshot = snapshotFromOlderVersion();
    const reportedFailure = jest.spyOn(console, 'error').mockImplementation(() => {});
    const store = createStore();

    await store.dispatch(switchWorkspace(WORKSPACE_UID));

    expect(specTabPaths(store)).toEqual([]);
    expect(activeTabType(store)).toBe('workspaceOverview');
    expect(reportedFailure).not.toHaveBeenCalled();

    reportedFailure.mockRestore();
  });
});

describe('reopening API spec tabs on Windows, where file paths ignore case', () => {
  const WORKSPACE_SPELLING = 'C:/Workspaces/Team/Petstore.yaml';
  const SNAPSHOT_SPELLING = 'c:/workspaces/team/petstore.yaml';

  let switchWorkspace;

  beforeAll(async () => {
    jest.resetModules();
    jest.doMock('platform', () => ({ os: { family: 'Windows' } }));
    window.ipcRenderer = { invoke: jest.fn(mockIpcInvoke) };
    ({ switchWorkspace } = await import('./actions'));
  });

  afterAll(() => {
    jest.dontMock('platform');
    jest.resetModules();
  });

  it('reopens the saved tab when the workspace spells the same file with different capitals', async () => {
    workspaceApiSpecPaths = [WORKSPACE_SPELLING];
    snapshot = snapshotWith({ apiSpecTabs: [SNAPSHOT_SPELLING] });
    const store = createStore();

    await store.dispatch(switchWorkspace(WORKSPACE_UID));

    expect(specTabPaths(store)).toEqual([WORKSPACE_SPELLING]);
  });

  it('focuses the spec that was active even though its saved path is spelled differently', async () => {
    workspaceApiSpecPaths = [WORKSPACE_SPELLING];
    snapshot = snapshotWith({ apiSpecTabs: [SNAPSHOT_SPELLING], activeApiSpecTabPathname: SNAPSHOT_SPELLING });
    const store = createStore();

    await store.dispatch(switchWorkspace(WORKSPACE_UID));

    expect(activeTabType(store)).toBe('api-spec');
  });

  it('still skips a saved tab for a spec the workspace no longer holds', async () => {
    workspaceApiSpecPaths = [WORKSPACE_SPELLING];
    snapshot = snapshotWith({ apiSpecTabs: [SNAPSHOT_SPELLING, 'C:/Workspaces/Team/Orders.yaml'] });
    const store = createStore();

    await store.dispatch(switchWorkspace(WORKSPACE_UID));

    expect(specTabPaths(store)).toEqual([WORKSPACE_SPELLING]);
  });
});

describe('reopening the workspace\'s own tabs when a workspace is opened', () => {
  let switchWorkspace;

  beforeAll(async () => {
    window.ipcRenderer = { invoke: jest.fn(mockIpcInvoke) };
    ({ switchWorkspace } = await import('./actions'));
  });

  const workspaceTabTypes = (store) =>
    store.getState().tabs.tabs
      .filter((tab) => tab.type === 'workspaceOverview' || tab.type === 'workspaceEnvironments')
      .map((tab) => tab.type)
      .sort();

  it('reopens Overview and Environments that were open in the background', async () => {
    workspaceApiSpecPaths = [];
    snapshot = snapshotWith({ workspaceTabs: ['workspaceOverview', 'workspaceEnvironments'] });
    const store = createStore();

    await store.dispatch(switchWorkspace(WORKSPACE_UID));

    expect(workspaceTabTypes(store)).toEqual(['workspaceEnvironments', 'workspaceOverview']);
  });

  it('does not reopen Environments when it was closed', async () => {
    workspaceApiSpecPaths = [];
    snapshot = snapshotWith({ workspaceTabs: ['workspaceOverview'] });
    const store = createStore();

    await store.dispatch(switchWorkspace(WORKSPACE_UID));

    expect(workspaceTabTypes(store)).toEqual(['workspaceOverview']);
  });
});
