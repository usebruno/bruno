const { describe, it, expect, beforeEach } = require('@jest/globals');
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

const toast = require('react-hot-toast');
const collectionsReducer = require('providers/ReduxStore/slices/collections').default;
const { runWithMountedCollections, dropPendingMountAction } = require('providers/ReduxStore/slices/collections/actions');

const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

const buildCollection = (uid, overrides = {}) => ({
  uid,
  name: uid,
  pathname: `/collections/${uid}`,
  brunoConfig: {},
  mountStatus: 'unmounted',
  environments: [],
  collapsed: true,
  items: [],
  ...overrides
});

const buildStore = (collections) =>
  configureStore({
    reducer: {
      app: (state = { preferences: { cache: { file: { enabled: false } } } }) => state,
      collections: collectionsReducer
    },
    preloadedState: {
      collections: { collectionSortOrder: 'default', collections, tempDirectories: {} }
    }
  });

const mockIpc = () => {
  const listeners = new Set();
  const mounts = {};

  window.ipcRenderer = {
    invoke: jest.fn((channel, payload) => {
      if (channel === 'renderer:mount-collection') {
        mounts[payload.collectionUid] = deferred();
        return mounts[payload.collectionUid].promise;
      }
      return Promise.resolve(null);
    }),
    on: jest.fn((channel, handler) => {
      const listener = { channel, handler };
      listeners.add(listener);
      return () => listeners.delete(listener);
    })
  };

  const emitMounted = (payload) => {
    [...listeners]
      .filter((listener) => listener.channel === 'main:collection-mounted')
      .forEach((listener) => listener.handler(payload));
  };

  const finishMount = async (collectionUid) => {
    mounts[collectionUid].resolve('/tmp/transient');
    emitMounted({ collectionUid });
    await flush();
  };

  const mountInvokeCount = () => window.ipcRenderer.invoke.mock.calls.filter(([channel]) => channel === 'renderer:mount-collection').length;

  return { mounts, emitMounted, finishMount, mountInvokeCount, listenerCount: () => listeners.size };
};

const actionTarget = () => {
  const action = jest.fn();
  return { action, ranWith: () => action.mock.calls.map(([collections]) => collections.map((collection) => collection.uid)) };
};

describe('runWithMountedCollections', () => {
  beforeEach(() => {
    toast.error.mockClear();
  });

  it('runs the action at once, without mounting, when every collection is ready', async () => {
    const ipc = mockIpc();
    const store = buildStore([buildCollection('col-a', { mountStatus: 'mounted' })]);
    const { action, ranWith } = actionTarget();

    store.dispatch(runWithMountedCollections(['col-a'], action));

    expect(ranWith()).toEqual([['col-a']]);
    expect(ipc.mountInvokeCount()).toBe(0);
  });

  it('mounts an unmounted collection and runs the action only after the mount finishes', async () => {
    const ipc = mockIpc();
    const store = buildStore([buildCollection('col-a')]);
    const { action, ranWith } = actionTarget();

    const run = store.dispatch(runWithMountedCollections(['col-a'], action));
    await flush();

    expect(store.getState().collections.collections[0].mountStatus).toBe('mounting');
    expect(action).not.toHaveBeenCalled();

    await ipc.finishMount('col-a');
    await run;

    expect(ranWith()).toEqual([['col-a']]);
    expect(store.getState().collections.collections[0].mountStatus).toBe('mounted');
    expect(ipc.listenerCount()).toBe(0);
  });

  it('skips restoring tabs when skipTabRestore is passed as a mount option', async () => {
    const ipc = mockIpc();
    const store = buildStore([buildCollection('col-a')]);

    const run = store.dispatch(runWithMountedCollections(['col-a'], jest.fn(), { skipTabRestore: true }));
    await flush();
    await ipc.finishMount('col-a');
    await run;

    const channels = window.ipcRenderer.invoke.mock.calls.map(([channel]) => channel);
    expect(channels).not.toContain('renderer:snapshot:get-tabs');
  });

  it('waits for a collection that is already mounting without mounting it again', async () => {
    const ipc = mockIpc();
    const store = buildStore([buildCollection('col-a', { mountStatus: 'mounting' })]);
    const { action, ranWith } = actionTarget();

    const run = store.dispatch(runWithMountedCollections(['col-a'], action));
    await flush();

    expect(ipc.mountInvokeCount()).toBe(0);
    expect(action).not.toHaveBeenCalled();

    ipc.emitMounted({ collectionUid: 'col-a' });
    await run;

    expect(ranWith()).toEqual([['col-a']]);
  });

  it('waits for the mounted event of a mounted collection that is still loading, without mounting it again', async () => {
    const ipc = mockIpc();
    const store = buildStore([buildCollection('col-a', { mountStatus: 'mounted', isLoading: true })]);
    const { action, ranWith } = actionTarget();

    const run = store.dispatch(runWithMountedCollections(['col-a'], action));
    await flush();

    expect(action).not.toHaveBeenCalled();
    ipc.emitMounted({ collectionUid: 'col-b' });
    await flush();
    expect(action).not.toHaveBeenCalled();

    ipc.emitMounted({ collectionUid: 'col-a' });
    await run;

    expect(ranWith()).toEqual([['col-a']]);
    expect(ipc.mountInvokeCount()).toBe(0);
  });

  it('mounts only the unmounted collections and runs the action once all of them are ready', async () => {
    const ipc = mockIpc();
    const store = buildStore([buildCollection('col-a', { mountStatus: 'mounted' }), buildCollection('col-b'), buildCollection('col-c')]);
    const { action, ranWith } = actionTarget();

    const run = store.dispatch(runWithMountedCollections(['col-a', 'col-b', 'col-c'], action));
    await flush();

    expect(ipc.mountInvokeCount()).toBe(2);
    await ipc.finishMount('col-b');
    expect(action).not.toHaveBeenCalled();

    await ipc.finishMount('col-c');
    await run;

    expect(ranWith()).toEqual([['col-a', 'col-b', 'col-c']]);
  });

  it('runs only the latest action when a second one starts while the first waits, and lets both mounts finish', async () => {
    const ipc = mockIpc();
    const store = buildStore([buildCollection('col-a'), buildCollection('col-b')]);
    const first = actionTarget();
    const second = actionTarget();

    const firstRun = store.dispatch(runWithMountedCollections(['col-a'], first.action));
    await flush();
    const secondRun = store.dispatch(runWithMountedCollections(['col-b'], second.action));
    await flush();

    await ipc.finishMount('col-b');
    await secondRun;
    expect(second.ranWith()).toEqual([['col-b']]);

    await ipc.finishMount('col-a');
    await firstRun;
    expect(first.action).not.toHaveBeenCalled();
    expect(store.getState().collections.collections.map((collection) => collection.mountStatus)).toEqual(['mounted', 'mounted']);
  });

  it('drops a waiting action when an action on a ready collection runs meanwhile', async () => {
    const ipc = mockIpc();
    const store = buildStore([buildCollection('col-a'), buildCollection('col-b', { mountStatus: 'mounted' })]);
    const waiting = actionTarget();
    const immediate = actionTarget();

    const waitingRun = store.dispatch(runWithMountedCollections(['col-a'], waiting.action));
    await flush();
    store.dispatch(runWithMountedCollections(['col-b'], immediate.action));
    expect(immediate.ranWith()).toEqual([['col-b']]);

    await ipc.finishMount('col-a');
    await waitingRun;
    expect(waiting.action).not.toHaveBeenCalled();
  });

  it('drops a waiting action after dropPendingMountAction and still finishes the mount', async () => {
    const ipc = mockIpc();
    const store = buildStore([buildCollection('col-a')]);
    const { action } = actionTarget();

    const run = store.dispatch(runWithMountedCollections(['col-a'], action));
    await flush();
    dropPendingMountAction();

    await ipc.finishMount('col-a');
    await run;

    expect(action).not.toHaveBeenCalled();
    expect(store.getState().collections.collections[0].mountStatus).toBe('mounted');
  });

  it('shows an error, skips the action and resets the status when the mount fails', async () => {
    const ipc = mockIpc();
    const store = buildStore([buildCollection('col-a')]);
    const { action } = actionTarget();
    const consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});

    const run = store.dispatch(runWithMountedCollections(['col-a'], action));
    await flush();
    ipc.mounts['col-a'].reject(new Error('Mount failed'));
    await run;

    expect(action).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith('Failed to mount collection');
    expect(store.getState().collections.collections[0].mountStatus).toBe('unmounted');
    expect(ipc.listenerCount()).toBe(0);
    consoleError.mockRestore();
  });

  it('shows an error and skips the action when the mounted event carries an error', async () => {
    const ipc = mockIpc();
    const store = buildStore([buildCollection('col-a', { mountStatus: 'mounting' })]);
    const { action } = actionTarget();
    const consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});

    const run = store.dispatch(runWithMountedCollections(['col-a'], action));
    await flush();
    ipc.emitMounted({ collectionUid: 'col-a', error: 'Mount failed' });
    await run;

    expect(action).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith('Failed to mount collection');
    consoleError.mockRestore();
  });

  it('shows no error for a failed mount whose action was already replaced', async () => {
    const ipc = mockIpc();
    const store = buildStore([buildCollection('col-a'), buildCollection('col-b')]);
    const consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});

    const firstRun = store.dispatch(runWithMountedCollections(['col-a'], jest.fn()));
    await flush();
    store.dispatch(runWithMountedCollections(['col-b'], jest.fn()));
    await flush();

    ipc.mounts['col-a'].reject(new Error('Mount failed'));
    await firstRun;

    expect(toast.error).not.toHaveBeenCalled();
    consoleError.mockRestore();
  });

  it('shows an error and skips the action when a collection is not found', async () => {
    mockIpc();
    const store = buildStore([buildCollection('col-a')]);
    const { action } = actionTarget();
    const consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});

    await store.dispatch(runWithMountedCollections(['missing'], action));

    expect(action).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith('Failed to mount collection');
    consoleError.mockRestore();
  });
});
