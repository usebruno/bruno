const path = require('path');
const os = require('os');
const { describe, it, expect } = require('@jest/globals');
const { configureStore } = require('@reduxjs/toolkit');

jest.mock('@usebruno/schema', () => ({
  collectionSchema: { validate: () => Promise.resolve() },
  environmentSchema: { validate: () => Promise.resolve() },
  itemSchema: { validate: () => Promise.resolve() }
}));

jest.mock('react-hot-toast', () => ({
  success: jest.fn(),
  error: jest.fn()
}));

const collectionsReducer = require('providers/ReduxStore/slices/collections').default;
const { mountCollection } = require('providers/ReduxStore/slices/collections/actions');

const WORKSPACE_PATH = path.join(os.homedir(), 'Documents', 'Bruno', 'workspace');
const COLLECTION_PATH = path.join(WORKSPACE_PATH, 'collections', 'YamlBased');
const ENV_PATH = path.join(COLLECTION_PATH, 'environments', 'local.yml');
const ENV_UID = 'env-local-uid';
const TRANSIENT_DIR = path.join(os.tmpdir(), 'bruno-transient');

describe('mountCollection', () => {
  it('restores the saved collection environment after mount without touching the tabs', async () => {
    const store = configureStore({
      reducer: {
        app: (state = { preferences: { cache: { file: { enabled: false } } } }) => state,
        collections: collectionsReducer
      },
      preloadedState: {
        app: { preferences: { cache: { file: { enabled: false } } } },
        collections: {
          collectionSortOrder: 'default',
          collections: [{
            uid: 'col-yamlbased',
            pathname: COLLECTION_PATH,
            mountStatus: 'unmounted',
            environments: [{ uid: ENV_UID, name: 'local', pathname: ENV_PATH }],
            activeEnvironmentUid: null,
            collapsed: false,
            items: []
          }],
          tempDirectories: {}
        }
      }
    });

    window.ipcRenderer = {
      invoke: jest.fn((channel) => {
        if (channel === 'renderer:mount-collection') {
          return Promise.resolve(TRANSIENT_DIR);
        }

        if (channel === 'renderer:snapshot:get-collection') {
          return Promise.resolve({ environmentPath: ENV_PATH, selectedEnvironment: 'local' });
        }

        return Promise.resolve(null);
      })
    };

    await store.dispatch(mountCollection({
      collectionUid: 'col-yamlbased',
      collectionPathname: COLLECTION_PATH,
      brunoConfig: {},
      workspacePathname: WORKSPACE_PATH
    }));

    expect(store.getState().collections.collections[0]).toMatchObject({
      mountStatus: 'mounted',
      activeEnvironmentUid: ENV_UID
    });
    expect(window.ipcRenderer.invoke).toHaveBeenCalledWith(
      'renderer:snapshot:get-collection',
      COLLECTION_PATH,
      WORKSPACE_PATH
    );
  });
});
