const { describe, it, expect } = require('@jest/globals');
const {
  serializeSnapshot,
  shouldPreserveCollectionEnvironmentInSnapshot
} = require('providers/ReduxStore/middlewares/snapshot/serializeSnapshot');

const WORKSPACE_PATH = '/tmp/workspace';
const COLLECTION_PATH = '/tmp/workspace/collections/api';
const ENVIRONMENT_PATH = '/tmp/workspace/collections/api/environments/local.yml';

const makeExistingSnapshot = () => ({
  version: '0.0.1',
  activeWorkspacePath: WORKSPACE_PATH,
  extras: { devTools: { open: false, activeTab: 'terminal', tabs: {} } },
  workspaces: [
    {
      pathname: WORKSPACE_PATH,
      sorting: 'default',
      collections: [COLLECTION_PATH]
    }
  ],
  collections: [
    {
      pathname: COLLECTION_PATH,
      workspacePathname: WORKSPACE_PATH,
      environment: {
        collection: ENVIRONMENT_PATH,
        global: ''
      },
      environmentPath: ENVIRONMENT_PATH,
      selectedEnvironment: 'local',
      isOpen: false,
      isMounted: false,
      tabs: []
    }
  ]
});

const makeState = (collectionOverrides = {}) => ({
  app: {
    snapshotHydration: {
      pendingCollectionPathnames: []
    }
  },
  workspaces: {
    activeWorkspaceUid: 'ws-1',
    workspaces: [
      {
        uid: 'ws-1',
        pathname: WORKSPACE_PATH,
        collections: [{ path: COLLECTION_PATH }]
      }
    ]
  },
  collections: {
    collectionSortOrder: 'default',
    collections: [
      {
        uid: 'col-1',
        pathname: COLLECTION_PATH,
        mountStatus: 'unmounted',
        environments: [],
        activeEnvironmentUid: null,
        collapsed: true,
        ...collectionOverrides
      }
    ],
    tempDirectories: {}
  },
  tabs: {
    tabs: [],
    activeTabUid: null,
    onScreenWorkspaceUid: 'ws-1',
    hasRestoredSavedTabs: true,
    collectionUidsWithRestoredTabs: ['collection-1'],
    tabBarView: 'allTabs'
  },
  logs: {
    isConsoleOpen: false,
    activeTab: 'terminal'
  },
  globalEnvironments: {
    activeGlobalEnvironmentUid: null
  }
});

describe('shouldPreserveCollectionEnvironmentInSnapshot', () => {
  it('preserves when collection is unmounted and redux has no environment selection', () => {
    expect(shouldPreserveCollectionEnvironmentInSnapshot({
      collection: { mountStatus: 'unmounted', environments: [] },
      environmentPathFromRedux: '',
      selectedEnvironmentFromRedux: '',
      existingEnvironmentPath: ENVIRONMENT_PATH,
      existingSelectedEnvironment: 'local'
    })).toBe(true);
  });

  it('does not preserve when redux has an authoritative environment selection', () => {
    expect(shouldPreserveCollectionEnvironmentInSnapshot({
      collection: { mountStatus: 'unmounted', environments: [] },
      environmentPathFromRedux: ENVIRONMENT_PATH,
      selectedEnvironmentFromRedux: 'local',
      existingEnvironmentPath: ENVIRONMENT_PATH,
      existingSelectedEnvironment: 'local'
    })).toBe(false);
  });

  it('preserves when mounted collection has not hydrated environments yet', () => {
    expect(shouldPreserveCollectionEnvironmentInSnapshot({
      collection: { mountStatus: 'mounted', environments: [] },
      environmentPathFromRedux: '',
      selectedEnvironmentFromRedux: '',
      existingEnvironmentPath: ENVIRONMENT_PATH,
      existingSelectedEnvironment: 'local'
    })).toBe(true);
  });

  it('does not preserve when mounted collection is hydrated and selection was cleared', () => {
    expect(shouldPreserveCollectionEnvironmentInSnapshot({
      collection: {
        mountStatus: 'mounted',
        environments: [{ uid: 'env-1', name: 'local', pathname: ENVIRONMENT_PATH }]
      },
      environmentPathFromRedux: '',
      selectedEnvironmentFromRedux: '',
      existingEnvironmentPath: ENVIRONMENT_PATH,
      existingSelectedEnvironment: 'local'
    })).toBe(false);
  });
});

describe('serializeSnapshot workspace tab restoration', () => {
  it('records the active workspace tab type when the scratch collection tab is focused', async () => {
    const scratchCollectionUid = 'scratch-1';
    const state = makeState();
    state.workspaces.workspaces[0].scratchCollectionUid = scratchCollectionUid;
    state.tabs.tabs = [{ uid: `${scratchCollectionUid}-environments`, collectionUid: scratchCollectionUid, type: 'workspaceEnvironments' }];
    state.tabs.activeTabUid = `${scratchCollectionUid}-environments`;

    const snapshot = await serializeSnapshot(state, {
      getExistingSnapshot: async () => null
    });

    expect(snapshot.workspaces[0]).toMatchObject({
      activeWorkspaceTabType: 'workspaceEnvironments'
    });
  });

  it('does not record an active workspace tab type when a non-workspace tab is focused', async () => {
    const scratchCollectionUid = 'scratch-1';
    const state = makeState();
    state.workspaces.workspaces[0].scratchCollectionUid = scratchCollectionUid;
    state.tabs.tabs = [{ uid: 'req-1', collectionUid: COLLECTION_PATH, type: 'http-request' }];
    state.tabs.activeTabUid = 'req-1';

    const snapshot = await serializeSnapshot(state, {
      getExistingSnapshot: async () => null
    });

    expect(snapshot.workspaces[0]).toMatchObject({
      activeWorkspaceTabType: null
    });
  });
});

describe('serializeSnapshot API spec tabs', () => {
  const PETSTORE_PATH = '/tmp/workspace/petstore.yaml';
  const ORDERS_PATH = '/tmp/workspace/orders.yaml';

  const makeStateWithApiSpecTabs = () => {
    const scratchCollectionUid = 'scratch-1';
    const state = makeState();
    state.workspaces.workspaces[0].scratchCollectionUid = scratchCollectionUid;
    state.tabs.tabs = [
      { uid: `${scratchCollectionUid}-overview`, collectionUid: scratchCollectionUid, type: 'workspaceOverview' },
      { uid: 'api-spec::' + PETSTORE_PATH, collectionUid: scratchCollectionUid, type: 'api-spec', apiSpecPathname: PETSTORE_PATH },
      { uid: 'api-spec::' + ORDERS_PATH, collectionUid: scratchCollectionUid, type: 'api-spec', apiSpecPathname: ORDERS_PATH }
    ];
    return state;
  };

  it('remembers every open spec tab, so they all come back after a restart', async () => {
    const state = makeStateWithApiSpecTabs();

    const snapshot = await serializeSnapshot(state, { getExistingSnapshot: async () => null });

    expect(snapshot.workspaces[0].apiSpecTabs).toEqual([PETSTORE_PATH, ORDERS_PATH]);
  });

  it('remembers which spec tab was active', async () => {
    const state = makeStateWithApiSpecTabs();
    state.tabs.activeTabUid = 'api-spec::' + ORDERS_PATH;

    const snapshot = await serializeSnapshot(state, { getExistingSnapshot: async () => null });

    expect(snapshot.workspaces[0].activeApiSpecTabPathname).toBe(ORDERS_PATH);
  });

  it('records no active spec tab when the user is looking at something else', async () => {
    const state = makeStateWithApiSpecTabs();
    state.tabs.activeTabUid = 'scratch-1-overview';

    const snapshot = await serializeSnapshot(state, { getExistingSnapshot: async () => null });

    expect(snapshot.workspaces[0].activeApiSpecTabPathname).toBeNull();
  });

  it('records no spec tabs for a workspace that has none open', async () => {
    const state = makeState();
    state.workspaces.workspaces[0].scratchCollectionUid = 'scratch-1';

    const snapshot = await serializeSnapshot(state, { getExistingSnapshot: async () => null });

    expect(snapshot.workspaces[0].apiSpecTabs).toEqual([]);
  });
});

describe('serializeSnapshot workspace tabs', () => {
  it('remembers open Overview and Environments tabs even when a request is active', async () => {
    const state = makeState();
    state.workspaces.workspaces[0].scratchCollectionUid = 'scratch-1';
    state.tabs.tabs = [
      ...state.tabs.tabs,
      { uid: 'scratch-1-overview', collectionUid: 'scratch-1', type: 'workspaceOverview' },
      { uid: 'scratch-1-environments', collectionUid: 'scratch-1', type: 'workspaceEnvironments' }
    ];
    state.tabs.activeTabUid = 'req-1';

    const snapshot = await serializeSnapshot(state, { getExistingSnapshot: async () => null });

    expect(snapshot.workspaces[0].workspaceTabs).toEqual(['workspaceOverview', 'workspaceEnvironments']);
  });
});

describe('serializeSnapshot collection environment preservation', () => {
  it('creates a safe first-run snapshot when no existing snapshot is available', async () => {
    const snapshot = await serializeSnapshot(makeState(), {
      getExistingSnapshot: async () => null
    });

    expect(snapshot).toMatchObject({
      extras: {
        devTools: {
          open: false,
          activeTab: 'terminal',
          tabs: {
            terminal: {}
          }
        }
      }
    });
  });

  it('preserves existing environment fields for an unmounted collection without loaded environments', async () => {
    const snapshot = await serializeSnapshot(makeState(), {
      getExistingSnapshot: async () => makeExistingSnapshot()
    });

    expect(snapshot.collections).toHaveLength(1);
    expect(snapshot.collections[0]).toMatchObject({
      pathname: COLLECTION_PATH,
      workspacePathname: WORKSPACE_PATH,
      environmentPath: ENVIRONMENT_PATH,
      selectedEnvironment: 'local',
      environment: {
        collection: ENVIRONMENT_PATH,
        global: ''
      }
    });
  });

  it('preserves existing environment fields for a mounted but unhydrated collection', async () => {
    const snapshot = await serializeSnapshot(
      makeState({ mountStatus: 'mounted', environments: [], activeEnvironmentUid: null }),
      { getExistingSnapshot: async () => makeExistingSnapshot() }
    );

    expect(snapshot.collections[0]).toMatchObject({
      environmentPath: ENVIRONMENT_PATH,
      selectedEnvironment: 'local'
    });
  });

  it('writes redux environment selection when mounted collection is hydrated', async () => {
    const snapshot = await serializeSnapshot(
      makeState({
        mountStatus: 'mounted',
        activeEnvironmentUid: 'env-2',
        environments: [
          {
            uid: 'env-2',
            name: 'staging',
            pathname: '/tmp/workspace/collections/api/environments/staging.yml'
          }
        ]
      }),
      { getExistingSnapshot: async () => makeExistingSnapshot() }
    );

    expect(snapshot.collections[0]).toMatchObject({
      environmentPath: '/tmp/workspace/collections/api/environments/staging.yml',
      selectedEnvironment: 'staging'
    });
  });

  it('writes empty environment when mounted hydrated collection selection was cleared', async () => {
    const snapshot = await serializeSnapshot(
      makeState({
        mountStatus: 'mounted',
        activeEnvironmentUid: null,
        environments: [
          {
            uid: 'env-1',
            name: 'local',
            pathname: ENVIRONMENT_PATH
          }
        ]
      }),
      { getExistingSnapshot: async () => makeExistingSnapshot() }
    );

    expect(snapshot.collections[0]).toMatchObject({
      environmentPath: '',
      selectedEnvironment: ''
    });
  });
});

describe('serializeSnapshot tab bar', () => {
  const REQUEST_PATH = `${COLLECTION_PATH}/get-users.bru`;

  const makeStateWithTabs = () => {
    const state = makeState({ uid: 'collection-1', mountStatus: 'mounted', items: [{ uid: 'req-1', type: 'http-request', name: 'Get users', pathname: REQUEST_PATH, request: { method: 'GET' }, draft: { request: { method: 'POST' } } }] });
    state.workspaces.workspaces[0].scratchCollectionUid = 'scratch-1';
    state.tabs.tabs = [
      { uid: 'scratch-1-overview', collectionUid: 'scratch-1', type: 'workspaceOverview' },
      { uid: 'req-1', collectionUid: 'collection-1', type: 'http-request', preview: false },
      { uid: 'scratch-1-global-environment-settings', collectionUid: 'scratch-1', type: 'global-environment-settings', tabState: { environment: { tab: 'secrets' } } }
    ];
    state.tabs.activeTabUid = 'req-1';
    return state;
  };

  it('writes each tab\'s bar position, the saved method and the workspace\'s tab bar', async () => {
    const snapshot = await serializeSnapshot(makeStateWithTabs(), { getExistingSnapshot: async () => null });

    expect(snapshot.collections[0]).toMatchObject({
      tabsSaveNumber: 1,
      tabs: [expect.objectContaining({ pathname: REQUEST_PATH, barPosition: 1, savedRequestMethod: 'GET' })]
    });
    expect(snapshot.workspaces[0].workspaceTabs).toEqual(['workspaceOverview', 'global-environment-settings']);
    expect(snapshot.workspaces[0].tabBar).toEqual({
      workspaceTabPositions: { 'workspaceOverview': 0, 'global-environment-settings': 2 },
      workspaceTabState: { 'global-environment-settings': { environment: { tab: 'secrets' } } },
      lastSaveNumber: 1,
      tabBarView: 'allTabs',
      activeTabPosition: 1
    });
  });

  it('counts saves up from the last saved number and keeps tab bar keys it does not know', async () => {
    const existing = makeExistingSnapshot();
    existing.workspaces[0].tabBar = { lastSaveNumber: 4, customTabGroups: [{ id: 'g1' }] };

    const snapshot = await serializeSnapshot(makeStateWithTabs(), { getExistingSnapshot: async () => existing });

    expect(snapshot.workspaces[0].tabBar).toMatchObject({ lastSaveNumber: 5, customTabGroups: [{ id: 'g1' }] });
    expect(snapshot.collections[0].tabsSaveNumber).toBe(5);
  });

  it('keeps a collection\'s saved tabs until its tabs have been restored', async () => {
    const existing = makeExistingSnapshot();
    existing.collections[0].tabs = [{ type: 'collection-runner', accessor: 'type', permanent: true }];
    const state = makeStateWithTabs();
    state.tabs.collectionUidsWithRestoredTabs = [];

    const snapshot = await serializeSnapshot(state, { getExistingSnapshot: async () => existing });

    expect(snapshot.collections[0].tabs).toEqual([{ type: 'collection-runner', accessor: 'type', permanent: true }]);
  });

  it('keeps the workspace\'s saved tab fields while its tab bar is not restored yet', async () => {
    const existing = makeExistingSnapshot();
    existing.workspaces[0].workspaceTabs = ['workspaceEnvironments'];
    existing.workspaces[0].tabBar = { lastSaveNumber: 2 };
    const state = makeStateWithTabs();
    state.tabs.hasRestoredSavedTabs = false;

    const snapshot = await serializeSnapshot(state, { getExistingSnapshot: async () => existing });

    expect(snapshot.workspaces[0].workspaceTabs).toEqual(['workspaceEnvironments']);
    expect(snapshot.workspaces[0].tabBar).toEqual({ lastSaveNumber: 2 });
  });
});
