import { createSelector } from '@reduxjs/toolkit';
import { findCollectionByUid } from 'utils/collections';
import { DEFAULT_TAB_BAR_VIEW, getVisibleTabs } from 'utils/tabs/visible';

// The full tab array. Use only when the component needs to render all tabs.
export const selectTabs = (state) => state.tabs.tabs;

export const selectActiveTabUid = (state) => state.tabs.activeTabUid;

export const selectTabBarView = (state) => state.tabs.tabBarView || DEFAULT_TAB_BAR_VIEW;

export const selectOnScreenWorkspaceUid = (state) => state.tabs.onScreenWorkspaceUid ?? null;

export const selectHasRestoredSavedTabs = (state) => Boolean(state.tabs.hasRestoredSavedTabs);

export const selectVisibleTabs = createSelector(
  [selectTabs, selectActiveTabUid, selectTabBarView],
  (tabs, activeTabUid, tabBarView) => getVisibleTabs({ tabs, activeTabUid, tabBarView })
);

export const selectTabsOfAllBars = createSelector(
  [selectTabs, (state) => state.tabs.tabBarsOfOtherWorkspaces],
  (tabs, tabBarsOfOtherWorkspaces) => [
    ...tabs,
    ...Object.values(tabBarsOfOtherWorkspaces || {}).flatMap((tabBar) => tabBar.tabs)
  ]
);

export const selectTabOwnerName = (state, collectionUid) => {
  const workspace = state.workspaces.workspaces.find((candidate) => candidate.scratchCollectionUid === collectionUid);
  if (workspace) {
    return workspace.name || 'Untitled Workspace';
  }
  return findCollectionByUid(state.collections.collections, collectionUid)?.name || '';
};

export const selectTabByUid = (state, tabUid) =>
  tabUid ? state.tabs.tabs.find((t) => t.uid === tabUid) : undefined;

export const selectActiveTab = (state) =>
  selectTabByUid(state, state.tabs.activeTabUid);

export const getTabUidForItem = ({ itemUid, itemPathname, collectionUid }) => createSelector([
  (state) => state.tabs.tabs
], (tabs) => {
  const tabByUid = tabs.find((tab) => tab.uid === itemUid && (!collectionUid || tab.collectionUid === collectionUid));
  if (tabByUid) {
    return tabByUid.uid;
  }

  if (!itemPathname) {
    return null;
  }

  const tabByPathname = tabs.find((tab) => (
    tab.type !== 'response-example'
    && tab.pathname === itemPathname
    && (!collectionUid || tab.collectionUid === collectionUid)
  ));
  return tabByPathname?.uid || null;
});

export const isTabForItemActive = ({ itemUid, itemPathname, collectionUid }) => createSelector([
  (state) => state.tabs?.activeTabUid,
  (state) => state.tabs.tabs
], (activeTabUid, tabs) => {
  if (!activeTabUid) {
    return false;
  }

  const activeTab = tabs.find((tab) => tab.uid === activeTabUid);
  if (!activeTab) {
    return false;
  }

  if (collectionUid && activeTab.collectionUid !== collectionUid) {
    return false;
  }

  if (activeTabUid === itemUid) {
    return true;
  }

  if (!itemPathname) {
    return false;
  }

  return activeTab.type !== 'response-example' && activeTab.pathname === itemPathname;
});

export const selectActiveTabCollectionUid = createSelector([
  (state) => state.tabs.tabs,
  (state) => state.tabs.activeTabUid
], (tabs, activeTabUid) => tabs.find((tab) => tab.uid === activeTabUid)?.collectionUid ?? null);

export const selectIsActiveTabCollectionLoaded = createSelector([
  (state) => state.collections.collections,
  selectActiveTabCollectionUid
], (collections, collectionUid) => {
  const collection = collections.find((c) => c.uid === collectionUid);
  return Boolean(collection) && collection.mountStatus === 'mounted' && !collection.isLoading;
});
