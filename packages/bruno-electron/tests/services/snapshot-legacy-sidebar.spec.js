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

describe('snapshot written by a version that stored the sidebar', () => {
  beforeEach(() => {
    snapshotManager._lookupCache = null;
  });

  it('still loads and drops the sidebar entry', () => {
    mockStoreData = {
      version: '0.0.1',
      activeWorkspacePath: null,
      extras: {
        devTools: { open: true, activeTab: 'terminal', tabs: {} },
        sidebar: { width: 300, collapsed: true }
      },
      workspaces: [],
      collections: []
    };

    const snapshot = snapshotManager.getSnapshot();

    expect(snapshot.extras.devTools.open).toBe(true);
    expect(snapshot.extras).not.toHaveProperty('sidebar');
  });

  it('saves without the sidebar entry', () => {
    mockStoreData = { workspaces: [], collections: [] };

    const saved = snapshotManager.saveSnapshot({
      version: '0.0.1',
      activeWorkspacePath: null,
      extras: {
        devTools: { open: false, activeTab: 'terminal', tabs: {} },
        sidebar: { width: 300, collapsed: true }
      },
      workspaces: [],
      collections: []
    });

    expect(saved).toBe(true);
    expect(mockStoreData.extras).not.toHaveProperty('sidebar');
  });
});
