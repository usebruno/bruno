jest.mock('nanoid', () => ({
  customAlphabet: () => () => 'mock-uid'
}));

import { configureStore } from '@reduxjs/toolkit';
import collectionsReducer, {
  collectionUnlinkEnvFileEvent,
  responseCleared,
  requestCancelled,
  selectEnvironment,
  streamDataReceived
} from './index';
import globalEnvironmentsReducer, {
  _selectGlobalEnvironment,
  _renameGlobalEnvironment,
  _deleteGlobalEnvironment
} from '../global-environments';
import { sendRequest } from './actions';
import { sendNetworkRequest } from 'utils/network/index';

jest.mock('utils/network/index', () => ({
  sendNetworkRequest: jest.fn(),
  sendGrpcRequest: jest.fn(),
  sendWsRequest: jest.fn(),
  cancelNetworkRequest: jest.fn(() => Promise.resolve()),
  connectWS: jest.fn(),
  sendCollectionOauth2Request: jest.fn()
}));

jest.mock('utils/common/ipc', () => ({
  callIpc: jest.fn(() => Promise.resolve())
}));

jest.mock('react-hot-toast', () => ({
  __esModule: true,
  default: {
    error: jest.fn(),
    success: jest.fn()
  }
}));

const COLLECTION_UID = 'col-1';
const ITEM_1_UID = 'req-1';
const ITEM_2_UID = 'req-2';

const createTestStore = ({
  activeEnvironmentUid = null,
  environments = [
    {
      uid: 'env-prod',
      name: 'Production',
      variables: [
        { name: 'apiKey', value: 'super-secret-token', enabled: true, secret: true },
        { name: 'baseUrl', value: 'https://api.example.com', enabled: true, secret: false }
      ]
    },
    {
      uid: 'env-staging',
      name: 'Staging',
      variables: [
        { name: 'baseUrl', value: 'https://staging.example.com', enabled: true, secret: false }
      ]
    }
  ],
  activeGlobalEnvironmentUid = null,
  onAction = null,
  globalEnvironments = [
    {
      uid: 'genv-company',
      name: 'Company',
      color: '#2f6fdd',
      variables: [
        { name: 'globalSecret', value: 'global-secret-value', enabled: true, secret: true }
      ]
    },
    {
      uid: 'genv-personal',
      name: 'Personal',
      color: '#16a34a',
      variables: []
    }
  ]
} = {}) => {
  const observerMiddleware = () => (next) => (action) => {
    if (onAction) {
      return onAction(action, next);
    }
    return next(action);
  };

  return configureStore({
    middleware: (getDefaultMiddleware) =>
      getDefaultMiddleware({ serializableCheck: false }).concat(observerMiddleware),
    reducer: {
      collections: collectionsReducer,
      globalEnvironments: globalEnvironmentsReducer,
      workspaces: (state = { activeWorkspaceUid: 'ws-1' }) => state,
      tabs: (state = { tabs: [], activeTabUid: null }) => state
    },
    preloadedState: {
      collections: {
        collections: [
          {
            uid: COLLECTION_UID,
            name: 'Test Collection',
            pathname: '/tmp/test-collection',
            activeEnvironmentUid,
            environments,
            runtimeVariables: {},
            items: [
              {
                uid: ITEM_1_UID,
                name: 'Get Users',
                type: 'http-request',
                requestSent: { timestamp: 1000 },
                request: {
                  method: 'GET',
                  url: 'https://localhost:3000/users',
                  headers: [],
                  params: [],
                  body: { mode: 'none' }
                }
              },
              {
                uid: ITEM_2_UID,
                name: 'GraphQL Query',
                type: 'graphql-request',
                request: {
                  method: 'POST',
                  url: 'https://localhost:3000/graphql',
                  headers: [],
                  params: [],
                  body: { mode: 'graphql', graphql: { query: '{ hello }' } }
                }
              }
            ]
          }
        ]
      },
      globalEnvironments: {
        globalEnvironments,
        activeGlobalEnvironmentUid
      }
    }
  });
};

const getItem = (store, itemUid = ITEM_1_UID) =>
  store.getState().collections.collections[0].items.find((i) => i.uid === itemUid);

const createDeferred = () => {
  let resolve;
  const promise = new Promise((res) => {
    resolve = res;
  });
  return { promise, resolve };
};

describe('Response executionContext in sendRequest', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    window.promptForVariables = jest.fn(() => Promise.resolve({}));
  });

  it('captures selected collection environment and uses null for unselected global environment', async () => {
    const store = createTestStore({ activeEnvironmentUid: 'env-prod', activeGlobalEnvironmentUid: null });
    sendNetworkRequest.mockResolvedValue({ status: 200, data: { ok: true }, headers: {} });

    await store.dispatch(sendRequest(getItem(store, ITEM_1_UID), COLLECTION_UID));

    const item = getItem(store, ITEM_1_UID);
    expect(item.response.executionContext).toEqual({
      collectionEnvironment: { uid: 'env-prod', name: 'Production' },
      globalEnvironment: null
    });
    expect(JSON.stringify(item.response.executionContext)).not.toContain('super-secret-token');
    expect(JSON.stringify(item.response.executionContext)).not.toContain('https://api.example.com');
  });

  it('captures selected global environment and uses null for unselected collection environment', async () => {
    const store = createTestStore({ activeEnvironmentUid: null, activeGlobalEnvironmentUid: 'genv-company' });
    sendNetworkRequest.mockResolvedValue({ status: 200, data: { ok: true }, headers: {} });

    await store.dispatch(sendRequest(getItem(store, ITEM_1_UID), COLLECTION_UID));

    const item = getItem(store, ITEM_1_UID);
    expect(item.response.executionContext).toEqual({
      collectionEnvironment: null,
      globalEnvironment: { uid: 'genv-company', name: 'Company' }
    });
    expect(JSON.stringify(item.response.executionContext)).not.toContain('global-secret-value');
  });

  it.each([
    ['HTTP', ITEM_1_UID],
    ['GraphQL', ITEM_2_UID]
  ])('captures both collection and global environments for %s requests', async (_protocol, itemUid) => {
    const store = createTestStore({ activeEnvironmentUid: 'env-prod', activeGlobalEnvironmentUid: 'genv-company' });
    sendNetworkRequest.mockResolvedValue({ status: 200, data: { data: { hello: 'world' } }, headers: {} });

    await store.dispatch(sendRequest(getItem(store, itemUid), COLLECTION_UID));

    const item = getItem(store, itemUid);
    expect(item.response.executionContext).toEqual({
      collectionEnvironment: { uid: 'env-prod', name: 'Production' },
      globalEnvironment: { uid: 'genv-company', name: 'Company' }
    });
  });

  it('sets both environments to null when no environment is selected', async () => {
    const store = createTestStore({ activeEnvironmentUid: null, activeGlobalEnvironmentUid: null });
    sendNetworkRequest.mockResolvedValue({ status: 200, data: 'ok', headers: {} });

    await store.dispatch(sendRequest(getItem(store, ITEM_1_UID), COLLECTION_UID));

    expect(getItem(store, ITEM_1_UID).response.executionContext).toEqual({
      collectionEnvironment: null,
      globalEnvironment: null
    });
  });

  it('preserves executionContext when switching environments after receiving a response', async () => {
    const store = createTestStore({ activeEnvironmentUid: 'env-prod', activeGlobalEnvironmentUid: 'genv-company' });
    sendNetworkRequest.mockResolvedValue({ status: 200, data: 'ok', headers: {} });

    await store.dispatch(sendRequest(getItem(store, ITEM_1_UID), COLLECTION_UID));

    store.dispatch(selectEnvironment({ collectionUid: COLLECTION_UID, environmentUid: 'env-staging' }));
    store.dispatch(_selectGlobalEnvironment({ environmentUid: 'genv-personal' }));

    expect(getItem(store, ITEM_1_UID).response.executionContext).toEqual({
      collectionEnvironment: { uid: 'env-prod', name: 'Production' },
      globalEnvironment: { uid: 'genv-company', name: 'Company' }
    });
  });

  it('preserves executionContext captured at dispatch when switching environments while request is in flight', async () => {
    const store = createTestStore({ activeEnvironmentUid: 'env-prod', activeGlobalEnvironmentUid: 'genv-company' });
    const requestStarted = createDeferred();
    const networkResponse = createDeferred();
    sendNetworkRequest.mockImplementation(() => {
      requestStarted.resolve();
      return networkResponse.promise;
    });

    const requestPromise = store.dispatch(sendRequest(getItem(store, ITEM_1_UID), COLLECTION_UID));
    await requestStarted.promise;

    store.dispatch(selectEnvironment({ collectionUid: COLLECTION_UID, environmentUid: 'env-staging' }));
    store.dispatch(_selectGlobalEnvironment({ environmentUid: null }));

    networkResponse.resolve({ status: 200, data: 'ok', headers: {} });
    await requestPromise;

    expect(getItem(store, ITEM_1_UID).response.executionContext).toEqual({
      collectionEnvironment: { uid: 'env-prod', name: 'Production' },
      globalEnvironment: { uid: 'genv-company', name: 'Company' }
    });
  });

  it('replaces executionContext when executing the same request again after switching environments', async () => {
    const store = createTestStore({ activeEnvironmentUid: 'env-prod', activeGlobalEnvironmentUid: 'genv-company' });
    sendNetworkRequest.mockResolvedValue({ status: 200, data: 'ok', headers: {} });

    await store.dispatch(sendRequest(getItem(store, ITEM_1_UID), COLLECTION_UID));
    expect(getItem(store, ITEM_1_UID).response.executionContext).toEqual({
      collectionEnvironment: { uid: 'env-prod', name: 'Production' },
      globalEnvironment: { uid: 'genv-company', name: 'Company' }
    });

    store.dispatch(selectEnvironment({ collectionUid: COLLECTION_UID, environmentUid: 'env-staging' }));
    store.dispatch(_selectGlobalEnvironment({ environmentUid: 'genv-personal' }));

    await store.dispatch(sendRequest(getItem(store, ITEM_1_UID), COLLECTION_UID));
    expect(getItem(store, ITEM_1_UID).response.executionContext).toEqual({
      collectionEnvironment: { uid: 'env-staging', name: 'Staging' },
      globalEnvironment: { uid: 'genv-personal', name: 'Personal' }
    });
  });

  it('keeps distinct executionContext per request when executing another request with a different environment', async () => {
    const store = createTestStore({ activeEnvironmentUid: 'env-prod', activeGlobalEnvironmentUid: 'genv-company' });
    sendNetworkRequest.mockResolvedValue({ status: 200, data: 'ok', headers: {} });

    await store.dispatch(sendRequest(getItem(store, ITEM_1_UID), COLLECTION_UID));

    store.dispatch(selectEnvironment({ collectionUid: COLLECTION_UID, environmentUid: 'env-staging' }));
    store.dispatch(_selectGlobalEnvironment({ environmentUid: 'genv-personal' }));

    await store.dispatch(sendRequest(getItem(store, ITEM_2_UID), COLLECTION_UID));

    expect(getItem(store, ITEM_1_UID).response.executionContext).toEqual({
      collectionEnvironment: { uid: 'env-prod', name: 'Production' },
      globalEnvironment: { uid: 'genv-company', name: 'Company' }
    });
    expect(getItem(store, ITEM_2_UID).response.executionContext).toEqual({
      collectionEnvironment: { uid: 'env-staging', name: 'Staging' },
      globalEnvironment: { uid: 'genv-personal', name: 'Personal' }
    });
  });

  it('preserves executionContext when the captured environments are renamed or deleted after execution', async () => {
    const store = createTestStore({ activeEnvironmentUid: 'env-prod', activeGlobalEnvironmentUid: 'genv-company' });
    sendNetworkRequest.mockResolvedValue({ status: 200, data: 'ok', headers: {} });

    await store.dispatch(sendRequest(getItem(store, ITEM_1_UID), COLLECTION_UID));

    // Rename and delete the actual captured global environment, and delete the captured collection environment
    store.dispatch(_renameGlobalEnvironment({ environmentUid: 'genv-company', name: 'Renamed Company' }));
    expect(
      store.getState().globalEnvironments.globalEnvironments.find((e) => e.uid === 'genv-company')?.name
    ).toBe('Renamed Company');

    store.dispatch(_deleteGlobalEnvironment({ environmentUid: 'genv-company' }));
    expect(
      store.getState().globalEnvironments.globalEnvironments.find((e) => e.uid === 'genv-company')
    ).toBeUndefined();

    store.dispatch(collectionUnlinkEnvFileEvent({
      data: { uid: 'env-prod' },
      meta: { collectionUid: COLLECTION_UID }
    }));
    expect(
      store.getState().collections.collections[0].environments.find((e) => e.uid === 'env-prod')
    ).toBeUndefined();

    expect(getItem(store, ITEM_1_UID).response.executionContext).toEqual({
      collectionEnvironment: { uid: 'env-prod', name: 'Production' },
      globalEnvironment: { uid: 'genv-company', name: 'Company' }
    });
  });

  it('preserves executionContext for HTTP 500 and rejected network error responses', async () => {
    const errorResponseDispatched = createDeferred();
    let captureNextResponse = false;
    const store = createTestStore({
      activeEnvironmentUid: 'env-prod',
      activeGlobalEnvironmentUid: 'genv-company',
      onAction: (action, next) => {
        const result = next(action);
        if (captureNextResponse && action?.type === 'collections/responseReceived') {
          errorResponseDispatched.resolve(action);
        }
        return result;
      }
    });

    sendNetworkRequest.mockResolvedValueOnce({ status: 500, data: { error: 'Internal' }, headers: {} });
    await store.dispatch(sendRequest(getItem(store, ITEM_1_UID), COLLECTION_UID));
    expect(getItem(store, ITEM_1_UID).response.executionContext).toEqual({
      collectionEnvironment: { uid: 'env-prod', name: 'Production' },
      globalEnvironment: { uid: 'genv-company', name: 'Company' }
    });

    captureNextResponse = true;
    sendNetworkRequest.mockRejectedValueOnce(new Error('connect ECONNREFUSED'));
    store.dispatch(sendRequest(getItem(store, ITEM_2_UID), COLLECTION_UID));
    await errorResponseDispatched.promise;

    const errorItem = getItem(store, ITEM_2_UID);
    expect(errorItem.response.isError).toBe(true);
    expect(errorItem.response.executionContext).toEqual({
      collectionEnvironment: { uid: 'env-prod', name: 'Production' },
      globalEnvironment: { uid: 'genv-company', name: 'Company' }
    });
  });

  it('clears executionContext when response is cleared', async () => {
    const store = createTestStore({ activeEnvironmentUid: 'env-prod', activeGlobalEnvironmentUid: null });
    sendNetworkRequest.mockResolvedValue({ status: 200, data: 'ok', headers: {} });

    await store.dispatch(sendRequest(getItem(store, ITEM_1_UID), COLLECTION_UID));
    expect(getItem(store, ITEM_1_UID).response.executionContext).toBeDefined();

    store.dispatch(responseCleared({ collectionUid: COLLECTION_UID, itemUid: ITEM_1_UID }));
    expect(getItem(store, ITEM_1_UID).response).toBeNull();
  });

  it('preserves executionContext on streaming responses across stream chunks and stream stop', async () => {
    const store = createTestStore({ activeEnvironmentUid: 'env-prod', activeGlobalEnvironmentUid: 'genv-company' });
    sendNetworkRequest.mockResolvedValue({
      status: 200,
      stream: { running: true },
      data: [],
      dataBuffer: Buffer.from(''),
      headers: {}
    });

    await store.dispatch(sendRequest(getItem(store, ITEM_1_UID), COLLECTION_UID));

    store.dispatch(streamDataReceived({
      collectionUid: COLLECTION_UID,
      itemUid: ITEM_1_UID,
      seq: 1,
      timestamp: Date.now(),
      data: { data: 'chunk-1' }
    }));

    const streamingItem = getItem(store, ITEM_1_UID);
    expect(streamingItem.response.stream.running).toBe(true);
    expect(streamingItem.response.data).toHaveLength(1);
    expect(streamingItem.response.data[0].message).toBe('chunk-1');
    expect(streamingItem.response.executionContext).toEqual({
      collectionEnvironment: { uid: 'env-prod', name: 'Production' },
      globalEnvironment: { uid: 'genv-company', name: 'Company' }
    });

    store.dispatch(requestCancelled({ collectionUid: COLLECTION_UID, itemUid: ITEM_1_UID, seq: 2 }));
    const stoppedItem = getItem(store, ITEM_1_UID);
    expect(stoppedItem.response.stream.running).toBeNull();
    expect(stoppedItem.response.data[0].message).toBe('Connection Closed');
    expect(stoppedItem.response.executionContext).toEqual({
      collectionEnvironment: { uid: 'env-prod', name: 'Production' },
      globalEnvironment: { uid: 'genv-company', name: 'Company' }
    });
  });

  it('preserves REQUEST_CANCELLED error representation and attaches executionContext on IPC cancel response', async () => {
    const store = createTestStore({ activeEnvironmentUid: 'env-prod', activeGlobalEnvironmentUid: 'genv-company' });
    sendNetworkRequest.mockResolvedValue({
      statusText: 'REQUEST_CANCELLED',
      isCancel: true,
      error: 'REQUEST_CANCELLED',
      timeline: []
    });

    await store.dispatch(sendRequest(getItem(store, ITEM_1_UID), COLLECTION_UID));

    const item = getItem(store, ITEM_1_UID);
    expect(item.response).toMatchObject({
      statusText: 'REQUEST_CANCELLED',
      isCancel: true,
      error: 'REQUEST_CANCELLED',
      executionContext: {
        collectionEnvironment: { uid: 'env-prod', name: 'Production' },
        globalEnvironment: { uid: 'genv-company', name: 'Company' }
      }
    });
  });

  it('dispatches null response without executionContext when a request is cancelled', async () => {
    const store = createTestStore({ activeEnvironmentUid: 'env-prod', activeGlobalEnvironmentUid: null });
    sendNetworkRequest.mockRejectedValue(
      new Error('Error invoking remote method \'send-http-request\': Error: Request cancelled')
    );

    const cancelDispatched = createDeferred();
    const dispatchedActions = [];
    const dispatch = (action) => {
      dispatchedActions.push(action);
      if (action?.type === 'collections/responseReceived') {
        cancelDispatched.resolve(action);
      }
      return Promise.resolve();
    };

    sendRequest(getItem(store, ITEM_1_UID), COLLECTION_UID)(dispatch, store.getState);
    const receivedAction = await cancelDispatched.promise;

    expect(receivedAction.payload).toEqual({
      itemUid: ITEM_1_UID,
      collectionUid: COLLECTION_UID,
      response: null
    });
    expect(dispatchedActions.filter((a) => a?.type === 'collections/responseReceived')).toHaveLength(1);
  });
});
