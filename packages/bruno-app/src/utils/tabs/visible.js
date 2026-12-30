export const TAB_BAR_VIEW = {
  ALL_TABS: 'allTabs',
  BY_COLLECTION: 'byCollection'
};

export const DEFAULT_TAB_BAR_VIEW = TAB_BAR_VIEW.ALL_TABS;

const TAB_BAR_VIEWS = new Set(Object.values(TAB_BAR_VIEW));

export const isTabBarView = (view) => TAB_BAR_VIEWS.has(view);

export const getTabGroupKey = (tab) => tab.collectionUid;

export const getActiveTab = (tabBar) => tabBar.tabs.find((tab) => tab.uid === tabBar.activeTabUid) || null;

export const getVisibleTabs = (tabBar) => {
  if ((tabBar.tabBarView || DEFAULT_TAB_BAR_VIEW) !== TAB_BAR_VIEW.BY_COLLECTION) {
    return tabBar.tabs;
  }

  const activeTab = getActiveTab(tabBar);
  if (!activeTab) {
    return [];
  }

  const groupKey = getTabGroupKey(activeTab);
  return tabBar.tabs.filter((tab) => getTabGroupKey(tab) === groupKey);
};
