import tabsReducer from 'providers/ReduxStore/slices/tabs';
import { closeTabs, removeCollection } from './actions';

const WORKSPACE = {
  uid: 'ws',
  scratchCollectionUid: 'scratch',
  collections: [{ path: '/payments' }, { path: '/users' }]
};

const COLLECTIONS = [
  { uid: 'scratch', pathname: '/scratch', mountStatus: 'mounted', name: 'Scratch', items: [] },
  { uid: 'payments', pathname: '/payments', mountStatus: 'mounted', name: 'Payments', items: [] },
  { uid: 'users', pathname: '/users', mountStatus: 'mounted', name: 'Users', items: [] }
];

const tab = (uid, collectionUid, type = 'request') => ({ uid, collectionUid, type });

const createStore = (tabs, activeTabUid) => {
  const state = {
    workspaces: { activeWorkspaceUid: 'ws', workspaces: [WORKSPACE] },
    collections: { collections: COLLECTIONS, tempDirectories: {} },
    tabs: { ...tabsReducer(undefined, { type: '@@init' }), tabs, activeTabUid }
  };
  const getState = () => state;
  const dispatch = (action) => {
    if (typeof action === 'function') return action(dispatch, getState);
    state.tabs = tabsReducer(state.tabs, action);
    return action;
  };
  return { state, dispatch, getState };
};

const runClose = async (tabs, activeTabUid, closingUid, options = {}) => {
  const { state, dispatch, getState } = createStore(tabs, activeTabUid);
  await closeTabs({ tabUids: [closingUid], ...options })(dispatch, getState);
  return state.tabs;
};

const runRemoveCollection = async (tabs, activeTabUid, collectionUid) => {
  const { state, dispatch, getState } = createStore(tabs, activeTabUid);
  await removeCollection(collectionUid)(dispatch, getState);
  return state.tabs;
};

describe('closeTabs — focus after a close', () => {
  beforeEach(() => {
    window.ipcRenderer = { invoke: jest.fn().mockResolvedValue({}) };
  });

  it('focuses the nearest tab to the right, even in another collection', async () => {
    const tabs = [tab('p1', 'payments'), tab('u1', 'users'), tab('u2', 'users')];
    const result = await runClose(tabs, 'p1', 'p1');

    expect(result.activeTabUid).toBe('u1');
  });

  it('focuses the nearest tab to the left when none follows', async () => {
    const tabs = [tab('u1', 'users'), tab('u2', 'users'), tab('p1', 'payments')];
    const result = await runClose(tabs, 'p1', 'p1');

    expect(result.activeTabUid).toBe('u2');
  });

  it('shows the start page when no other tab is left, without opening the overview', async () => {
    const result = await runClose([tab('p1', 'payments')], 'p1', 'p1');

    expect(result.activeTabUid).toBeNull();
    expect(result.tabs).toEqual([]);
  });

  it('shows the start page after closing the overview as the last tab', async () => {
    const result = await runClose([tab('scratch-overview', 'scratch', 'workspaceOverview')], 'scratch-overview', 'scratch-overview');

    expect(result.activeTabUid).toBeNull();
    expect(result.tabs).toEqual([]);
  });

  it('moves from the workspace to its nearest neighbour when Overview is closed', async () => {
    const tabs = [tab('p1', 'payments'), tab('u1', 'users'), tab('scratch-overview', 'scratch', 'workspaceOverview')];
    const result = await runClose(tabs, 'scratch-overview', 'scratch-overview');

    expect(result.activeTabUid).toBe('u1');
  });

  it('stays in the same collection while it still has tabs', async () => {
    const tabs = [tab('p1', 'payments'), tab('p2', 'payments'), tab('u1', 'users')];
    const result = await runClose(tabs, 'p1', 'p1');

    expect(result.activeTabUid).toBe('p2');
  });

  it('keeps closed tabs out of the reopen list when reopenable is false', async () => {
    const tabs = [tab('p1', 'payments'), tab('u1', 'users')];
    const reopenable = await runClose(tabs, 'p1', 'p1');
    const notReopenable = await runClose(tabs, 'p1', 'p1', { reopenable: false });

    expect(reopenable.recentlyClosedTabs.map((t) => t.uid)).toEqual(['p1']);
    expect(notReopenable.recentlyClosedTabs).toEqual([]);
  });
});

describe('removeCollection — focus when the active collection is removed', () => {
  beforeEach(() => {
    window.ipcRenderer = { invoke: jest.fn().mockResolvedValue(['other-workspace']) };
  });

  it('focuses the nearest remaining tab when the active collection is removed', async () => {
    const tabs = [tab('p1', 'payments'), tab('u1', 'users')];
    const result = await runRemoveCollection(tabs, 'p1', 'payments');

    expect(result.activeTabUid).toBe('u1');
  });

  it('keeps the current tab when a background collection is removed', async () => {
    const tabs = [tab('p1', 'payments'), tab('u1', 'users')];
    const result = await runRemoveCollection(tabs, 'u1', 'payments');

    expect(result.activeTabUid).toBe('u1');
  });
});
