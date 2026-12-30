import reducer, {
  addTab,
  closeTabs,
  closeAllCollectionTabs,
  focusTab,
  mergeSavedTabs,
  reopenLastClosedTab,
  reorderTabs,
  setTabBarView,
  switchTab
} from 'providers/ReduxStore/slices/tabs';
import { setActiveWorkspace, removeWorkspace } from 'providers/ReduxStore/slices/workspaces';
import { removeCollection } from 'providers/ReduxStore/slices/collections';
import { getVisibleTabs, TAB_BAR_VIEW } from 'utils/tabs/visible';

const request = (uid, collectionUid, extra = {}) => ({ uid, collectionUid, type: 'http-request', pathname: `/${collectionUid}/${uid}.bru`, ...extra });
const open = (state, payload) => reducer(state, addTab(payload));
const tabUids = (state) => state.tabs.map((tab) => tab.uid);
const previewUids = (state) => state.tabs.filter((tab) => tab.preview).map((tab) => tab.uid);

const workspaceAState = () => {
  let state = reducer(undefined, setActiveWorkspace('ws-a'));
  state = open(state, request('a1', 'orders', { preview: false }));
  state = open(state, request('a2', 'users', { preview: false }));
  return state;
};

describe('one tab bar per workspace', () => {
  it('starts with an empty bar in the All tabs view that the first workspace adopts', () => {
    const state = reducer(undefined, setActiveWorkspace('ws-a'));

    expect(state.onScreenWorkspaceUid).toBe('ws-a');
    expect(state.tabs).toEqual([]);
    expect(state.tabBarView).toBe(TAB_BAR_VIEW.ALL_TABS);
    expect(state.tabBarsOfOtherWorkspaces).toEqual({});
  });

  it('keeps the bar of the workspace you leave and brings it back unchanged', () => {
    let state = workspaceAState();
    state = reducer(state, setActiveWorkspace('ws-b'));

    expect(state.onScreenWorkspaceUid).toBe('ws-b');
    expect(state.tabs).toEqual([]);
    expect(tabUidsOf(state.tabBarsOfOtherWorkspaces['ws-a'])).toEqual(['a1', 'a2']);

    state = open(state, request('b1', 'pets'));
    state = reducer(state, setActiveWorkspace('ws-a'));

    expect(tabUids(state)).toEqual(['a1', 'a2']);
    expect(state.activeTabUid).toBe('a2');
    expect(tabUidsOf(state.tabBarsOfOtherWorkspaces['ws-b'])).toEqual(['b1']);
    expect(state.tabBarsOfOtherWorkspaces['ws-a']).toBeUndefined();
  });

  it('keeps each workspace its own tabs for a collection in both workspaces', () => {
    let state = reducer(undefined, setActiveWorkspace('ws-a'));
    state = open(state, request('get-order', 'orders', { preview: false }));
    state = reducer(state, setActiveWorkspace('ws-b'));
    state = open(state, request('list-orders', 'orders', { preview: false }));
    state = reducer(state, setActiveWorkspace('ws-a'));

    expect(tabUids(state)).toEqual(['get-order']);
    expect(tabUidsOf(state.tabBarsOfOtherWorkspaces['ws-b'])).toEqual(['list-orders']);
  });

  it('keeps the view and the closed tabs with their workspace', () => {
    let state = workspaceAState();
    state = reducer(state, setTabBarView({ view: TAB_BAR_VIEW.BY_COLLECTION }));
    state = reducer(state, closeTabs({ tabUids: ['a1'] }));
    state = reducer(state, setActiveWorkspace('ws-b'));

    expect(state.tabBarView).toBe(TAB_BAR_VIEW.ALL_TABS);
    expect(state.recentlyClosedTabs).toEqual([]);

    state = reducer(state, setActiveWorkspace('ws-a'));

    expect(state.tabBarView).toBe(TAB_BAR_VIEW.BY_COLLECTION);
    expect(state.recentlyClosedTabs.map((tab) => tab.uid)).toEqual(['a1']);
  });

  it('opens a tab in a background workspace without touching the bar on screen', () => {
    let state = workspaceAState();
    state = reducer(state, setActiveWorkspace('ws-b'));
    state = open(state, { ...request('a3', 'orders'), workspaceUid: 'ws-a' });

    expect(state.tabs).toEqual([]);
    expect(state.activeTabUid).toBeNull();
    expect(tabUidsOf(state.tabBarsOfOtherWorkspaces['ws-a'])).toEqual(['a1', 'a2', 'a3']);
    expect(state.tabBarsOfOtherWorkspaces['ws-a'].activeTabUid).toBe('a3');
  });

  it('drops a removed background workspace, and empties the bar when the removed one is on screen', () => {
    let state = workspaceAState();
    state = reducer(state, setActiveWorkspace('ws-b'));
    state = reducer(state, removeWorkspace('ws-a'));

    expect(state.tabBarsOfOtherWorkspaces['ws-a']).toBeUndefined();

    state = open(state, request('b1', 'pets'));
    state = reducer(state, removeWorkspace('ws-b'));

    expect(state.tabs).toEqual([]);
    expect(state.onScreenWorkspaceUid).toBeNull();
  });
});

describe('views', () => {
  it('shows every tab in All tabs and only the active tab\'s collection in By collection', () => {
    let state = workspaceAState();
    state = open(state, request('a3', 'orders', { preview: false }));

    expect(getVisibleTabs(state).map((tab) => tab.uid)).toEqual(['a1', 'a2', 'a3']);

    state = reducer(state, setTabBarView({ view: TAB_BAR_VIEW.BY_COLLECTION }));

    expect(getVisibleTabs(state).map((tab) => tab.uid)).toEqual(['a1', 'a3']);

    state = reducer(state, focusTab({ uid: 'a2' }));

    expect(getVisibleTabs(state).map((tab) => tab.uid)).toEqual(['a2']);
  });

  it('can focus a tab while switching the view', () => {
    let state = workspaceAState();
    state = reducer(state, setTabBarView({ view: TAB_BAR_VIEW.BY_COLLECTION, focusTabUid: 'a1' }));

    expect(state.activeTabUid).toBe('a1');
    expect(state.tabBarView).toBe(TAB_BAR_VIEW.BY_COLLECTION);
  });

  it('ignores an unknown view', () => {
    const state = reducer(workspaceAState(), setTabBarView({ view: 'sideways' }));

    expect(state.tabBarView).toBe(TAB_BAR_VIEW.ALL_TABS);
  });

  it('moves between visible tabs only', () => {
    let state = workspaceAState();
    state = open(state, request('a3', 'orders', { preview: false }));
    state = reducer(state, setTabBarView({ view: TAB_BAR_VIEW.BY_COLLECTION }));
    state = reducer(state, switchTab({ direction: 'pagedown' }));

    expect(state.activeTabUid).toBe('a1');
  });
});

describe('one preview tab per bar', () => {
  it('replaces the preview wherever it is, even from another collection', () => {
    let state = reducer(undefined, setActiveWorkspace('ws-a'));
    state = open(state, request('a1', 'orders'));
    state = open(state, request('b1', 'users'));
    state = open(state, request('a2', 'orders'));

    expect(tabUids(state)).toEqual(['a2']);
    expect(previewUids(state)).toEqual(['a2']);
  });

  it('keeps the preview when a permanent tab opens', () => {
    let state = reducer(undefined, setActiveWorkspace('ws-a'));
    state = open(state, request('a1', 'orders'));
    state = open(state, request('a9', 'orders', { preview: false }));

    expect(tabUids(state)).toEqual(['a1', 'a9']);
    expect(previewUids(state)).toEqual(['a1']);
  });

  it('replaces a preview hidden by By collection and appends the new one', () => {
    let state = reducer(undefined, setActiveWorkspace('ws-a'));
    state = open(state, request('a1', 'orders', { preview: false }));
    state = open(state, request('b1', 'users'));
    state = open(state, request('a2', 'orders', { preview: false }));
    state = reducer(state, setTabBarView({ view: TAB_BAR_VIEW.BY_COLLECTION }));
    state = open(state, request('a3', 'orders'));

    expect(tabUids(state)).toEqual(['a1', 'a2', 'a3']);
    expect(previewUids(state)).toEqual(['a3']);
  });

  it('focuses an open singleton instead of opening a second one', () => {
    let state = reducer(undefined, setActiveWorkspace('ws-a'));
    state = open(state, { uid: 'runner-1', collectionUid: 'orders', type: 'collection-runner' });
    state = open(state, request('a1', 'orders', { preview: false }));
    state = open(state, { uid: 'runner-2', collectionUid: 'orders', type: 'collection-runner' });

    expect(tabUids(state)).toEqual(['runner-1', 'a1']);
    expect(state.activeTabUid).toBe('runner-1');
  });
});

describe('closing', () => {
  it('focuses the nearest visible tab to the right, then to the left', () => {
    let state = workspaceAState();
    state = open(state, request('a3', 'orders', { preview: false }));
    state = reducer(state, focusTab({ uid: 'a2' }));
    state = reducer(state, closeTabs({ tabUids: ['a2'] }));

    expect(state.activeTabUid).toBe('a3');

    state = reducer(state, closeTabs({ tabUids: ['a3'] }));

    expect(state.activeTabUid).toBe('a1');
  });

  it('in By collection, stays inside the collection while it has tabs', () => {
    let state = reducer(undefined, setActiveWorkspace('ws-a'));
    state = open(state, request('a1', 'orders', { preview: false }));
    state = open(state, request('b1', 'users', { preview: false }));
    state = open(state, request('a2', 'orders', { preview: false }));
    state = reducer(state, setTabBarView({ view: TAB_BAR_VIEW.BY_COLLECTION }));
    state = reducer(state, closeTabs({ tabUids: ['a2'] }));

    expect(state.activeTabUid).toBe('a1');

    state = reducer(state, closeTabs({ tabUids: ['a1'] }));

    expect(state.activeTabUid).toBe('b1');
  });

  it('returns to the tab an app tab was opened from', () => {
    let state = workspaceAState();
    state = open(state, { uid: 'prefs', collectionUid: 'scratch', type: 'preferences', tabUidToFocusOnClose: 'a1' });
    state = reducer(state, closeTabs({ tabUids: ['prefs'] }));

    expect(state.activeTabUid).toBe('a1');
  });

  it('remembers closed tabs so they reopen left to right, and never the transient ones', () => {
    let state = workspaceAState();
    state = open(state, request('scratch-req', 'orders', { preview: false, isTransient: true }));
    state = reducer(state, closeTabs({ tabUids: ['a1', 'a2', 'scratch-req'] }));
    state = reducer(state, reopenLastClosedTab());
    state = reducer(state, reopenLastClosedTab());
    state = reducer(state, reopenLastClosedTab());

    expect(tabUids(state)).toEqual(['a1', 'a2']);
  });

  it('does not remember tabs closed because their target is gone', () => {
    let state = workspaceAState();
    state = reducer(state, closeTabs({ tabUids: ['a1'], reopenable: false }));

    expect(state.recentlyClosedTabs).toEqual([]);
  });

  it('closes a collection\'s tabs in one workspace and keeps the listed ones', () => {
    let state = workspaceAState();
    state = open(state, request('a3', 'orders', { preview: false }));
    state = reducer(state, closeTabs({ tabUids: ['a3'] }));
    state = reducer(state, closeAllCollectionTabs({ collectionUid: 'orders', keepUids: ['a1'] }));

    expect(tabUids(state)).toEqual(['a1', 'a2']);
    expect(state.recentlyClosedTabs).toEqual([]);
  });

  it('keeps a collection marked as restored when only its tabs are closed', () => {
    let state = workspaceAState();
    state = reducer(state, mergeSavedTabs({ collectionUid: 'orders', tabs: [] }));
    state = reducer(state, closeAllCollectionTabs({ collectionUid: 'orders' }));

    expect(state.collectionUidsWithRestoredTabs).toEqual(['orders']);

    state = reducer(state, removeCollection({ collectionUid: 'orders' }));

    expect(state.collectionUidsWithRestoredTabs).toEqual([]);
  });

  it('drops a collection\'s tabs from every workspace', () => {
    let state = workspaceAState();
    state = reducer(state, setActiveWorkspace('ws-b'));
    state = open(state, request('b1', 'orders', { preview: false }));
    state = reducer(state, removeCollection({ collectionUid: 'orders' }));

    expect(state.tabs).toEqual([]);
    expect(state.activeTabUid).toBeNull();
    expect(tabUidsOf(state.tabBarsOfOtherWorkspaces['ws-a'])).toEqual(['a2']);
  });
});

describe('reopening', () => {
  it('in By collection reopens the last tab closed in the collection on screen', () => {
    let state = reducer(undefined, setActiveWorkspace('ws-a'));
    state = open(state, request('a1', 'orders', { preview: false }));
    state = open(state, request('a2', 'orders', { preview: false }));
    state = open(state, request('b1', 'users', { preview: false }));
    state = reducer(state, closeTabs({ tabUids: ['a2'] }));
    state = reducer(state, closeTabs({ tabUids: ['b1'] }));
    state = reducer(state, setTabBarView({ view: TAB_BAR_VIEW.BY_COLLECTION, focusTabUid: 'a1' }));
    state = reducer(state, reopenLastClosedTab());

    expect(state.activeTabUid).toBe('a2');
  });

  it('in All tabs reopens the last closed tab of any collection, as a permanent tab', () => {
    let state = workspaceAState();
    state = open(state, request('b1', 'users'));
    state = reducer(state, closeTabs({ tabUids: ['b1'] }));
    state = reducer(state, reopenLastClosedTab());

    expect(state.activeTabUid).toBe('b1');
    expect(state.tabs.find((tab) => tab.uid === 'b1').preview).toBe(false);
  });

  it('focuses the tab when it is already open', () => {
    let state = workspaceAState();
    state = reducer(state, closeTabs({ tabUids: ['a1'] }));
    state = open(state, request('a1', 'orders', { preview: false }));
    state = reducer(state, focusTab({ uid: 'a2' }));
    state = reducer(state, reopenLastClosedTab());

    expect(tabUids(state)).toEqual(['a2', 'a1']);
    expect(state.activeTabUid).toBe('a1');
  });
});

describe('reordering', () => {
  it('ignores a drag onto a tab the view hides', () => {
    let state = reducer(undefined, setActiveWorkspace('ws-a'));
    state = open(state, request('a1', 'orders', { preview: false }));
    state = open(state, request('b1', 'users', { preview: false }));
    state = open(state, request('a2', 'orders', { preview: false }));
    state = reducer(state, setTabBarView({ view: TAB_BAR_VIEW.BY_COLLECTION }));
    state = reducer(state, reorderTabs({ sourceUid: 'a2', targetUid: 'b1' }));

    expect(tabUids(state)).toEqual(['a1', 'b1', 'a2']);

    state = reducer(state, reorderTabs({ sourceUid: 'a2', targetUid: 'a1' }));

    expect(tabUids(state)).toEqual(['a2', 'a1', 'b1']);
  });
});

function tabUidsOf(tabBar) {
  return tabBar.tabs.map((tab) => tab.uid);
}
