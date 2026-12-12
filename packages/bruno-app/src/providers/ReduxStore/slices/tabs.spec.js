import reducer, { addTab, restoreTabs, closeTabs, closeAllCollectionTabs, focusTab, switchTab, reorderTabs, syncTabUid, reopenLastClosedTab, clearActiveTab, setSidebarRevealRequest, setExampleEditMode, clearExampleEditModesForItems } from 'providers/ReduxStore/slices/tabs';
import { getApiSpecTabUid } from 'utils/api-specs';
import { cycleRecentlyUsedTab, finishRecentTabCycle } from './tabs';

const COLLECTION_UID = 'col-1';
const MOCK_SERVER_UID = 'mock-server-1';
const PETSTORE_PATH = '/workspace/petstore.yaml';
const ORDERS_PATH = '/workspace/orders.yaml';
const OTHER_COLLECTION_UID = 'col-2';

describe('recently used tabs', () => {
  const openTab = (state, uid, options = {}) => reducer(state, addTab({
    uid,
    collectionUid: COLLECTION_UID,
    preview: false,
    ...options
  }));
  const openThreeTabs = () => ['a', 'b', 'c'].reduce((state, uid) => openTab(state, uid), undefined);

  it('starts with no visit history', () => {
    expect(reducer(undefined, { type: 'init' }).recentlyUsedTabUids).toEqual([]);
  });

  it('records opened and focused tabs most recent first without duplicates', () => {
    let state = openThreeTabs();
    expect(state.recentlyUsedTabUids).toEqual(['c', 'b', 'a']);

    state = reducer(state, focusTab({ uid: 'a' }));
    state = reducer(state, focusTab({ uid: 'a' }));
    expect(state.recentlyUsedTabUids).toEqual(['a', 'c', 'b']);
    expect(state.tabs.map((tab) => tab.uid)).toEqual(['a', 'b', 'c']);
  });

  it('records opening an already open tab as a visit', () => {
    const state = openTab(openThreeTabs(), 'b');
    expect(state.recentlyUsedTabUids).toEqual(['b', 'c', 'a']);
    expect(state.tabs).toHaveLength(3);
  });

  it('does not record an unknown tab or change history when dragging tabs', () => {
    let state = reducer(openThreeTabs(), focusTab({ uid: 'missing' }));
    state = reducer(state, reorderTabs({ sourceUid: 'a', targetUid: 'c' }));
    expect(state.recentlyUsedTabUids).toEqual(['c', 'b', 'a']);
  });

  it('records selection through the existing tab switch action', () => {
    const state = reducer(openThreeTabs(), switchTab({ direction: 'pageup' }));
    expect(state.activeTabUid).toBe('b');
    expect(state.recentlyUsedTabUids).toEqual(['b', 'c', 'a']);
  });

  it('removes closed tabs and records the replacement active tab', () => {
    let state = reducer(openThreeTabs(), closeTabs({ tabUids: ['b'] }));
    expect(state.recentlyUsedTabUids).toEqual(['c', 'a']);
    state = reducer(state, closeTabs({ tabUids: ['c'] }));
    expect(state.activeTabUid).toBe('a');
    expect(state.recentlyUsedTabUids).toEqual(['a']);
    state = reducer(state, closeTabs({ tabUids: ['a'] }));
    expect(state.recentlyUsedTabUids).toEqual([]);
  });

  it('removes a closed collection from history while preserving other tabs', () => {
    let state = openTab(openThreeTabs(), 'other', { collectionUid: OTHER_COLLECTION_UID });
    state = reducer(state, closeAllCollectionTabs({ collectionUid: COLLECTION_UID }));
    expect(state.recentlyUsedTabUids).toEqual(['other']);
  });

  it('removes replaced preview tabs from history', () => {
    let state = openTab(undefined, 'a', { preview: true });
    state = openTab(state, 'b');
    expect(state.recentlyUsedTabUids).toEqual(['b']);
  });

  it('records a reopened tab as the most recent visit', () => {
    let state = reducer(openThreeTabs(), closeTabs({ tabUids: ['b'] }));
    state = reducer(state, reopenLastClosedTab({ collectionUid: COLLECTION_UID }));
    expect(state.recentlyUsedTabUids).toEqual(['b', 'c', 'a']);
  });

  it('preserves visit order when a tab UID changes', () => {
    const state = reducer(openThreeTabs(), syncTabUid({ oldUid: 'b', newUid: 'renamed-b' }));
    expect(state.recentlyUsedTabUids).toEqual(['c', 'renamed-b', 'a']);
  });

  it.each(['a', 'b'])('commits the pending visit when reconciling tab %s during a cycle', (oldUid) => {
    let state = reducer(openThreeTabs(), cycleRecentlyUsedTab());
    expect(state.activeTabUid).toBe('b');
    state = reducer(state, syncTabUid({ oldUid, newUid: `renamed-${oldUid}` }));
    const selectedUid = oldUid === 'b' ? 'renamed-b' : 'b';
    expect(state.recentlyUsedTabUids[0]).toBe(selectedUid);
    expect(state.recentTabCycle).toBeNull();

    state = reducer(state, cycleRecentlyUsedTab());
    expect(state.activeTabUid).toBe('c');
    state = reducer(state, finishRecentTabCycle());
    state = reducer(state, cycleRecentlyUsedTab());
    expect(state.activeTabUid).toBe(selectedUid);
  });

  it('keeps history when showing the start page without an active tab', () => {
    const state = reducer(openThreeTabs(), clearActiveTab());
    expect(state.activeTabUid).toBeNull();
    expect(state.recentlyUsedTabUids).toEqual(['c', 'b', 'a']);
  });

  it('handles existing state without a visit history', () => {
    const previousState = { ...openThreeTabs() };
    delete previousState.recentlyUsedTabUids;
    const state = reducer(previousState, focusTab({ uid: 'a' }));
    expect(state.recentlyUsedTabUids).toEqual(['a']);
  });

  it('drops history for tabs removed by collection restoration', () => {
    const state = reducer(openThreeTabs(), restoreTabs({
      collection: { uid: COLLECTION_UID, pathname: '/workspace/demo' },
      tabs: [],
      activeTab: null
    }));
    expect(state.recentlyUsedTabUids).toEqual([]);
  });
});

const openApiSpecTab = (state, pathname, tabName, collectionUid = COLLECTION_UID) => reducer(state, addTab({
  uid: getApiSpecTabUid(collectionUid, pathname),
  collectionUid,
  type: 'api-spec',
  apiSpecPathname: pathname,
  tabName
}));

const makeCollection = () => ({
  uid: COLLECTION_UID,
  pathname: '/workspace/collections/demo'
});

describe('tabs mock-server dedup', () => {
  it('addTab focuses existing mock-server tab for the same mockServerUid', () => {
    let state = reducer(undefined, addTab({
      uid: MOCK_SERVER_UID,
      collectionUid: COLLECTION_UID,
      mockServerUid: MOCK_SERVER_UID,
      tabName: 'Dog API',
      type: 'mock-server'
    }));

    state = reducer(state, addTab({
      uid: 'other-uid',
      collectionUid: COLLECTION_UID,
      mockServerUid: MOCK_SERVER_UID,
      tabName: 'Dog API',
      type: 'mock-server'
    }));

    expect(state.tabs).toHaveLength(1);
    expect(state.tabs[0].uid).toBe(MOCK_SERVER_UID);
    expect(state.activeTabUid).toBe(MOCK_SERVER_UID);
  });

  it('addTab focuses legacy mock-server-dashboard tab and migrates type to mock-server', () => {
    const legacyState = {
      tabs: [{
        uid: MOCK_SERVER_UID,
        collectionUid: COLLECTION_UID,
        mockServerUid: MOCK_SERVER_UID,
        type: 'mock-server-dashboard',
        tabName: 'Dog API'
      }],
      activeTabUid: null,
      recentlyClosedTabs: []
    };

    const state = reducer(legacyState, addTab({
      uid: 'new-uid',
      collectionUid: COLLECTION_UID,
      mockServerUid: MOCK_SERVER_UID,
      tabName: 'Dog API',
      type: 'mock-server'
    }));

    expect(state.tabs).toHaveLength(1);
    expect(state.tabs[0].type).toBe('mock-server');
    expect(state.activeTabUid).toBe(MOCK_SERVER_UID);
  });

  it('addTab focuses legacy mocker tab and migrates type to mock-server', () => {
    const legacyState = {
      tabs: [{
        uid: MOCK_SERVER_UID,
        collectionUid: COLLECTION_UID,
        mockServerUid: MOCK_SERVER_UID,
        type: 'mocker',
        tabName: 'Dog API'
      }],
      activeTabUid: null,
      recentlyClosedTabs: []
    };

    const state = reducer(legacyState, addTab({
      uid: 'new-uid',
      collectionUid: COLLECTION_UID,
      mockServerUid: MOCK_SERVER_UID,
      tabName: 'Dog API',
      type: 'mock-server'
    }));

    expect(state.tabs).toHaveLength(1);
    expect(state.tabs[0].type).toBe('mock-server');
    expect(state.activeTabUid).toBe(MOCK_SERVER_UID);
  });

  it('restoreTabs skips duplicate mock-server snapshots for the same mockServerUid', () => {
    const collection = makeCollection();
    const snapshotTabs = [
      { type: 'mock-server', mockServerUid: MOCK_SERVER_UID, name: 'Dog API', permanent: true },
      { type: 'mock-server', mockServerUid: MOCK_SERVER_UID, name: 'Dog API copy', permanent: true }
    ];

    const state = reducer(undefined, restoreTabs({
      collection,
      tabs: snapshotTabs,
      activeTab: { accessor: 'type::mockServerUid', value: MOCK_SERVER_UID }
    }));

    expect(state.tabs).toHaveLength(1);
    expect(state.tabs[0].mockServerUid).toBe(MOCK_SERVER_UID);
    expect(state.activeTabUid).toBe(MOCK_SERVER_UID);
  });
});

describe('example edit mode', () => {
  const makeExampleTabsState = () => ({
    tabs: [
      { uid: 'example-1', collectionUid: COLLECTION_UID, itemUid: 'item-1', type: 'response-example' },
      { uid: 'example-2', collectionUid: COLLECTION_UID, itemUid: 'item-2', type: 'response-example', openInEditMode: true },
      { uid: 'example-3', collectionUid: COLLECTION_UID, itemUid: 'item-3', type: 'response-example', openInEditMode: true }
    ],
    activeTabUid: 'example-1',
    recentlyClosedTabs: []
  });

  it('setExampleEditMode enters and exits edit mode on the tab', () => {
    let state = reducer(makeExampleTabsState(), setExampleEditMode({ uid: 'example-1', editMode: true }));
    expect(state.tabs[0].openInEditMode).toBe(true);

    state = reducer(state, setExampleEditMode({ uid: 'example-1', editMode: false }));
    expect(state.tabs[0].openInEditMode).toBeUndefined();
  });

  it('clearExampleEditModesForItems exits edit mode only for tabs of the given items', () => {
    const state = reducer(makeExampleTabsState(), clearExampleEditModesForItems({ itemUids: ['item-2'] }));

    expect(state.tabs[1].openInEditMode).toBeUndefined();
    expect(state.tabs[2].openInEditMode).toBe(true);
  });
});

describe('API spec tabs', () => {
  it('opens a second spec alongside the first instead of replacing it', () => {
    let state = openApiSpecTab(undefined, PETSTORE_PATH, 'petstore.yaml');
    state = openApiSpecTab(state, ORDERS_PATH, 'orders.yaml');

    expect(state.tabs).toHaveLength(2);
    expect(state.tabs.map((tab) => tab.apiSpecPathname)).toEqual([PETSTORE_PATH, ORDERS_PATH]);
    expect(state.activeTabUid).toBe(getApiSpecTabUid(COLLECTION_UID, ORDERS_PATH));
  });

  it('goes back to the tab a spec already has instead of opening it twice', () => {
    let state = openApiSpecTab(undefined, PETSTORE_PATH, 'petstore.yaml');
    state = openApiSpecTab(state, ORDERS_PATH, 'orders.yaml');
    state = openApiSpecTab(state, PETSTORE_PATH, 'petstore.yaml');

    expect(state.tabs).toHaveLength(2);
    expect(state.activeTabUid).toBe(getApiSpecTabUid(COLLECTION_UID, PETSTORE_PATH));
  });

  it('opens the spec as a permanent tab, so opening another one does not replace it', () => {
    const state = openApiSpecTab(undefined, PETSTORE_PATH, 'petstore.yaml');

    expect(state.tabs[0].preview).toBe(false);
  });

  it('gives each workspace its own tab for a spec the two workspaces share', () => {
    let state = openApiSpecTab(undefined, PETSTORE_PATH, 'petstore.yaml');
    state = openApiSpecTab(state, PETSTORE_PATH, 'petstore.yaml', OTHER_COLLECTION_UID);

    expect(state.tabs).toHaveLength(2);
    expect(state.tabs.map((tab) => tab.collectionUid)).toEqual([COLLECTION_UID, OTHER_COLLECTION_UID]);
    expect(state.activeTabUid).toBe(getApiSpecTabUid(OTHER_COLLECTION_UID, PETSTORE_PATH));
  });

  it('closes a spec tab without touching the other one', () => {
    let state = openApiSpecTab(undefined, PETSTORE_PATH, 'petstore.yaml');
    state = openApiSpecTab(state, ORDERS_PATH, 'orders.yaml');

    state = reducer(state, closeTabs({ tabUids: [getApiSpecTabUid(COLLECTION_UID, PETSTORE_PATH)] }));

    expect(state.tabs).toHaveLength(1);
    expect(state.tabs[0].apiSpecPathname).toBe(ORDERS_PATH);
  });

  it('records a sidebar reveal request so a repeat request is distinguishable', () => {
    let state = reducer(undefined, setSidebarRevealRequest({ uid: 'req-1', requestedAt: 100 }));
    expect(state.sidebarRevealRequest).toEqual({ uid: 'req-1', requestedAt: 100 });

    state = reducer(state, setSidebarRevealRequest({ uid: 'req-1', requestedAt: 200 }));
    expect(state.sidebarRevealRequest).toEqual({ uid: 'req-1', requestedAt: 200 });
  });
});

describe('closeTabs fallback', () => {
  const base = (tabs, activeTabUid) => ({ tabs, activeTabUid, recentlyClosedTabs: [] });

  it('shows the start page instead of a tab from another collection', () => {
    const state = base([
      { uid: 'hidden', collectionUid: OTHER_COLLECTION_UID, type: 'collection-settings' },
      { uid: 'req-1', collectionUid: COLLECTION_UID, type: 'http-request' }
    ], 'req-1');

    expect(reducer(state, closeTabs({ tabUids: ['req-1'] })).activeTabUid).toBeNull();
  });

  it('prefers a sibling tab, then the workspace overview', () => {
    const tabs = [
      { uid: 'scratch-overview', collectionUid: 'scratch', type: 'workspaceOverview' },
      { uid: 'req-1', collectionUid: COLLECTION_UID, type: 'http-request' },
      { uid: 'req-2', collectionUid: COLLECTION_UID, type: 'http-request' }
    ];

    expect(reducer(base(tabs, 'req-2'), closeTabs({ tabUids: ['req-2'] })).activeTabUid).toBe('req-1');
    expect(reducer(base(tabs, 'req-2'), closeTabs({ tabUids: ['req-1', 'req-2'] })).activeTabUid).toBe('scratch-overview');
  });
});
