jest.mock('nanoid', () => ({ customAlphabet: () => () => 'generated-uid' }));
jest.mock('@usebruno/schema', () => ({
  collectionSchema: { validate: () => Promise.resolve() },
  environmentSchema: { validate: () => Promise.resolve() },
  itemSchema: { validate: () => Promise.resolve() }
}));

import { configureStore } from '@reduxjs/toolkit';
import tabsReducer from 'providers/ReduxStore/slices/tabs';
import workspacesReducer, { setActiveWorkspace } from 'providers/ReduxStore/slices/workspaces';
import appReducer, { insertTaskIntoQueue } from 'providers/ReduxStore/slices/app';
import collectionsReducer, { collectionLoadedFromTree } from 'providers/ReduxStore/slices/collections';
import taskMiddleware from './middleware';

const ORDERS = {
  uid: 'orders',
  pathname: '/cols/orders',
  mountStatus: 'mounted',
  items: [{ uid: 'req-1', type: 'http-request', name: 'Get order', pathname: '/cols/orders/get-order.bru', request: { method: 'GET' } }]
};

const buildStore = () => configureStore({
  reducer: { tabs: tabsReducer, workspaces: workspacesReducer, app: appReducer, collections: collectionsReducer },
  middleware: (getDefaultMiddleware) => getDefaultMiddleware({ serializableCheck: false, immutableCheck: false }).prepend(taskMiddleware.middleware),
  preloadedState: {
    workspaces: {
      activeWorkspaceUid: null,
      workspaces: [
        { uid: 'ws-a', scratchCollectionUid: 'scratch-a', collections: [{ path: '/cols/orders' }] },
        { uid: 'ws-b', scratchCollectionUid: 'scratch-b', collections: [] }
      ]
    },
    collections: { collections: [ORDERS], collectionSortOrder: 'default', tempDirectories: {} }
  }
});

const queueOpenRequest = (store) => store.dispatch(insertTaskIntoQueue({
  uid: 'task-1',
  type: 'OPEN_REQUEST',
  collectionUid: 'orders',
  itemPathname: '/cols/orders/get-order.bru',
  preview: false
}));

describe('opening a request when its file lands', () => {
  it('opens it in the workspace on screen when that workspace holds the collection', () => {
    const store = buildStore();
    store.dispatch(setActiveWorkspace('ws-a'));
    queueOpenRequest(store);

    store.dispatch(collectionLoadedFromTree({ collectionUid: 'orders', tree: { items: ORDERS.items } }));

    expect(store.getState().tabs.tabs.map((tab) => tab.uid)).toEqual(['req-1']);
  });

  it('opens it in the workspace it was created in when the user switched away meanwhile', () => {
    const store = buildStore();
    store.dispatch(setActiveWorkspace('ws-a'));
    queueOpenRequest(store);
    store.dispatch(setActiveWorkspace('ws-b'));

    store.dispatch(collectionLoadedFromTree({ collectionUid: 'orders', tree: { items: ORDERS.items } }));

    expect(store.getState().tabs.tabs).toEqual([]);
    expect(store.getState().tabs.tabBarsOfOtherWorkspaces['ws-a'].tabs.map((tab) => tab.uid)).toEqual(['req-1']);
  });
});
