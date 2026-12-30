const { tabsSlice } = require('./index');

const { restoreTabBar, mergeSavedTabs, addTab } = tabsSlice.actions;
const reducer = tabsSlice.reducer;

const tab = (uid, collectionUid, extra = {}) => ({ uid, collectionUid, type: 'http-request', pathname: `/${collectionUid}/${uid}.bru`, ...extra });
const tabUids = (state) => state.tabs.map((candidate) => candidate.uid);
const freshBar = () => reducer(undefined, { type: '@@init' });

describe('restoreTabBar', () => {
  it('puts the saved tabs first and keeps the tabs opened while the restore was running', () => {
    const opened = reducer(freshBar(), addTab(tab('late', 'col-b', { preview: false })));

    const next = reducer(opened, restoreTabBar({ tabs: [tab('a1', 'col-a'), tab('b1', 'col-b')], activeTabUid: 'a1', collectionUidsWithRestoredTabs: ['col-a', 'col-b'] }));

    expect(tabUids(next)).toEqual(['a1', 'b1', 'late']);
  });

  it('keeps the user\'s tab when a saved tab is the same request', () => {
    const opened = reducer(freshBar(), addTab(tab('a1', 'col-a', { preview: false, requestPaneTab: 'body' })));

    const next = reducer(opened, restoreTabBar({ tabs: [tab('a1', 'col-a', { requestPaneTab: 'params' })], activeTabUid: 'a1' }));

    expect(next.tabs).toHaveLength(1);
    expect(next.tabs[0].requestPaneTab).toBe('body');
  });

  it('keeps the tab the user focused while the restore was running', () => {
    const opened = reducer(freshBar(), addTab(tab('late', 'col-b', { preview: false })));

    const next = reducer(opened, restoreTabBar({ tabs: [tab('a1', 'col-a')], activeTabUid: 'a1' }));

    expect(next.activeTabUid).toBe('late');
  });

  it('focuses the saved active tab when nothing was focused', () => {
    const next = reducer(freshBar(), restoreTabBar({ tabs: [tab('a1', 'col-a'), tab('a2', 'col-a')], activeTabUid: 'a2' }));

    expect(next.activeTabUid).toBe('a2');
  });

  it('keeps the user\'s preview as the only preview', () => {
    const opened = reducer(freshBar(), addTab(tab('late', 'col-b', { preview: true })));

    const next = reducer(opened, restoreTabBar({ tabs: [tab('a1', 'col-a', { preview: true })], activeTabUid: 'a1' }));

    expect(next.tabs.filter((candidate) => candidate.preview).map((candidate) => candidate.uid)).toEqual(['late']);
  });

  it('marks the bar and its collections as restored and applies the saved view', () => {
    const next = reducer(freshBar(), restoreTabBar({ tabs: [], activeTabUid: null, collectionUidsWithRestoredTabs: ['col-a'], tabBarView: 'byCollection' }));

    expect(next.hasRestoredSavedTabs).toBe(true);
    expect(next.collectionUidsWithRestoredTabs).toEqual(['col-a']);
    expect(next.tabBarView).toBe('byCollection');
  });
});

describe('mergeSavedTabs', () => {
  const restoredBar = () => reducer(freshBar(), restoreTabBar({
    tabs: [tab('a1', 'col-a', { savedBarPosition: 0 }), tab('a2', 'col-a', { savedBarPosition: 3 })],
    activeTabUid: 'a1',
    collectionUidsWithRestoredTabs: ['col-a']
  }));

  it('puts a late collection\'s tabs back at their saved positions', () => {
    const next = reducer(restoredBar(), mergeSavedTabs({
      collectionUid: 'col-b',
      tabs: [tab('b1', 'col-b', { savedBarPosition: 1 }), tab('b2', 'col-b', { savedBarPosition: 5 })]
    }));

    expect(tabUids(next)).toEqual(['a1', 'b1', 'a2', 'b2']);
    expect(next.collectionUidsWithRestoredTabs).toEqual(['col-a', 'col-b']);
  });

  it('adds tabs from an older save at the end', () => {
    const next = reducer(restoredBar(), mergeSavedTabs({ collectionUid: 'col-b', tabs: [tab('b1', 'col-b')] }));

    expect(tabUids(next)).toEqual(['a1', 'a2', 'b1']);
  });

  it('does nothing for a collection whose tabs were already restored', () => {
    const next = reducer(restoredBar(), mergeSavedTabs({ collectionUid: 'col-a', tabs: [tab('a9', 'col-a')] }));

    expect(tabUids(next)).toEqual(['a1', 'a2']);
  });

  it('moves focus only when asked', () => {
    const merged = reducer(restoredBar(), mergeSavedTabs({ collectionUid: 'col-b', tabs: [tab('b1', 'col-b')] }));
    const focused = reducer(restoredBar(), mergeSavedTabs({ collectionUid: 'col-b', tabs: [tab('b1', 'col-b')], activeTabUid: 'b1' }));

    expect(merged.activeTabUid).toBe('a1');
    expect(focused.activeTabUid).toBe('b1');
  });
});
