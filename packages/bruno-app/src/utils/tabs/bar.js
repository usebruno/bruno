import { DEFAULT_TAB_BAR_VIEW } from './visible';

export const TAB_BAR_KEYS = [
  'tabs',
  'activeTabUid',
  'recentlyClosedTabs',
  'hasRestoredSavedTabs',
  'collectionUidsWithRestoredTabs',
  'tabBarView'
];

export const createEmptyTabBar = () => ({
  tabs: [],
  activeTabUid: null,
  recentlyClosedTabs: [],
  hasRestoredSavedTabs: false,
  collectionUidsWithRestoredTabs: [],
  tabBarView: DEFAULT_TAB_BAR_VIEW
});

export const takeTabBar = (tabsState) => TAB_BAR_KEYS.reduce((tabBar, key) => {
  tabBar[key] = tabsState[key];
  return tabBar;
}, {});

export const putTabBar = (tabsState, tabBar) => {
  TAB_BAR_KEYS.forEach((key) => {
    tabsState[key] = tabBar[key];
  });
};

export const getTabBarForWorkspace = (tabsState, workspaceUid) => {
  if (workspaceUid === undefined || workspaceUid === null || workspaceUid === tabsState.onScreenWorkspaceUid) {
    return tabsState;
  }
  return tabsState.tabBarsOfOtherWorkspaces?.[workspaceUid];
};

export const getAllTabBars = (tabsState) => [
  tabsState,
  ...Object.values(tabsState.tabBarsOfOtherWorkspaces || {})
];

export const findWorkspaceOfTab = (tabsState, tabUid) => {
  if (tabsState.tabs.some((tab) => tab.uid === tabUid)) {
    return tabsState.onScreenWorkspaceUid ?? null;
  }
  return Object.keys(tabsState.tabBarsOfOtherWorkspaces || {}).find((workspaceUid) => (
    tabsState.tabBarsOfOtherWorkspaces[workspaceUid].tabs.some((tab) => tab.uid === tabUid)
  ));
};
