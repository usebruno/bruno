let mockStoreData = {};

jest.mock('electron-store', () => {
  return jest.fn().mockImplementation((opts = {}) => {
    mockStoreData = { ...(opts.defaults || {}) };
    return {
      get store() {
        return mockStoreData;
      },
      set store(value) {
        mockStoreData = value;
      },
      get: (key, fallback) => (key in mockStoreData ? mockStoreData[key] : fallback),
      set: (key, value) => {
        mockStoreData[key] = value;
      },
      delete: (key) => {
        delete mockStoreData[key];
      }
    };
  });
});

const snapshotManager = require('../../src/services/snapshot');

const workspacePath = '/workspaces/my-workspace';
const petstore = `${workspacePath}/petstore.yaml`;
const orders = `${workspacePath}/orders.yaml`;

const save = (workspace) =>
  snapshotManager.saveSnapshot({
    version: '0.0.1',
    activeWorkspacePath: workspacePath,
    extras: { devTools: { open: false, activeTab: '', tabs: {} } },
    workspaces: [
      {
        pathname: workspacePath,
        environment: '',
        lastActiveCollectionPathname: null,
        activeWorkspaceTabType: null,
        sorting: 'default',
        collections: [],
        ...workspace
      }
    ],
    collections: []
  });

const savedWorkspace = () => snapshotManager.getSnapshot().workspaces[0];

describe('workspace snapshot: open API specs', () => {
  beforeEach(() => {
    mockStoreData = { workspaces: [], collections: [] };
    snapshotManager._lookupCache = null;
  });

  it('remembers which API specs were open so they come back on the next launch', () => {
    expect(save({ apiSpecTabs: [petstore, orders], activeApiSpecTabPathname: orders })).toBe(true);

    expect(savedWorkspace().apiSpecTabs).toEqual([petstore, orders]);
    expect(savedWorkspace().activeApiSpecTabPathname).toBe(orders);
  });

  it('keeps one entry per spec when the same spec is listed twice', () => {
    save({ apiSpecTabs: [petstore, petstore, orders] });

    expect(savedWorkspace().apiSpecTabs).toEqual([petstore, orders]);
  });

  it('throws away entries that are not file paths', () => {
    save({ apiSpecTabs: [petstore, 123, null, '', orders] });

    expect(savedWorkspace().apiSpecTabs).toEqual([petstore, orders]);
  });

  it('records no open specs when a workspace has none', () => {
    save({});

    expect(savedWorkspace().apiSpecTabs).toEqual([]);
    expect(savedWorkspace().activeApiSpecTabPathname).toBeNull();
  });

  it('records no active spec when the value handed in is not a path', () => {
    save({ apiSpecTabs: [petstore], activeApiSpecTabPathname: 42 });

    expect(savedWorkspace().activeApiSpecTabPathname).toBeNull();
  });

  it('forgets the open specs when the snapshot is reset', () => {
    save({ apiSpecTabs: [petstore, orders], activeApiSpecTabPathname: orders });

    snapshotManager.resetSnapshot();

    expect(savedWorkspace().apiSpecTabs).toEqual([]);
    expect(savedWorkspace().activeApiSpecTabPathname).toBeNull();
  });
});

describe('workspace snapshot: tab bar', () => {
  beforeEach(() => {
    mockStoreData = { workspaces: [], collections: [] };
    snapshotManager._lookupCache = null;
  });

  it('keeps the tab bar, dropping invalid positions and keeping keys from newer builds', () => {
    save({
      tabBar: {
        workspaceTabPositions: { 'workspaceOverview': 0, 'preferences': -1, 'api-spec::/a.yaml': 'x' },
        activeTabPosition: 2,
        lastSaveNumber: 7,
        tabBarView: 'byCollection',
        workspaceTabState: { 'global-environment-settings': { environment: { tab: 'secrets' } }, 'broken': 'x' },
        customTabGroups: [{ id: 'g1' }]
      }
    });

    expect(savedWorkspace().tabBar).toEqual({
      workspaceTabPositions: { workspaceOverview: 0 },
      activeTabPosition: 2,
      lastSaveNumber: 7,
      tabBarView: 'byCollection',
      workspaceTabState: { 'global-environment-settings': { environment: { tab: 'secrets' } } },
      customTabGroups: [{ id: 'g1' }]
    });
  });

  it('keeps any workspace tab type, so Preferences and the Git tab come back after a restart', () => {
    save({ workspaceTabs: ['workspaceOverview', 'preferences', 'workspaceGit', 'preferences', ''], activeWorkspaceTabType: 'workspaceGit' });

    expect(savedWorkspace().workspaceTabs).toEqual(['workspaceOverview', 'preferences', 'workspaceGit']);
    expect(savedWorkspace().activeWorkspaceTabType).toBe('workspaceGit');
  });

  it('saves a workspace without a tab bar', () => {
    save({});

    expect(savedWorkspace().tabBar).toBeUndefined();
  });
});

describe('collection snapshot: tab positions', () => {
  beforeEach(() => {
    mockStoreData = { workspaces: [], collections: [] };
    snapshotManager._lookupCache = null;
  });

  const saveCollection = (collection) => snapshotManager.saveSnapshot({
    version: '0.0.1',
    activeWorkspacePath: workspacePath,
    extras: { devTools: { open: false, activeTab: '', tabs: {} } },
    workspaces: [],
    collections: [{
      pathname: '/cols/orders',
      workspacePathname: workspacePath,
      environment: { collection: '', global: '' },
      isOpen: true,
      isMounted: true,
      activeTab: null,
      ...collection
    }]
  });

  it('keeps each tab\'s bar position, its saved method and the collection\'s save number', () => {
    expect(saveCollection({
      tabsSaveNumber: 3,
      tabs: [{ type: 'http-request', accessor: 'pathname', pathname: '/cols/orders/a.bru', permanent: true, barPosition: 4, savedRequestMethod: 'POST' }]
    })).toBe(true);

    expect(snapshotManager.getSnapshot().collections[0]).toMatchObject({
      tabsSaveNumber: 3,
      tabs: [{ barPosition: 4, savedRequestMethod: 'POST' }]
    });
  });

  it('drops a position or method of the wrong kind instead of failing the save', () => {
    expect(saveCollection({
      tabsSaveNumber: -2,
      tabs: [{ type: 'http-request', accessor: 'pathname', pathname: '/cols/orders/a.bru', permanent: true, barPosition: 1.5, savedRequestMethod: 7 }]
    })).toBe(true);

    const saved = snapshotManager.getSnapshot().collections[0];
    expect(saved.tabsSaveNumber).toBeUndefined();
    expect(saved.tabs[0]).not.toHaveProperty('barPosition');
    expect(saved.tabs[0]).not.toHaveProperty('savedRequestMethod');
  });

  it('drops a saved tab that no longer validates instead of failing the whole save', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});

    expect(saveCollection({
      tabs: [
        { type: 'http-request', accessor: 'type::name', pathname: '/cols/orders/a.bru', permanent: true },
        { type: 'collection-runner', accessor: 'type', permanent: true }
      ]
    })).toBe(true);

    expect(snapshotManager.getSnapshot().collections[0].tabs).toEqual([{ type: 'collection-runner', accessor: 'type', permanent: true }]);
    warn.mockRestore();
  });
});
