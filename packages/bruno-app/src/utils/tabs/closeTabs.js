import { pickActiveTabAfterClose } from './focus';

export const MAX_RECENTLY_CLOSED_TABS = 200;

const rememberClosedTabs = (tabBar, closedTabs) => {
  const reopenableTabs = closedTabs.filter((tab) => !tab.isTransient).reverse();
  if (reopenableTabs.length === 0) {
    return;
  }

  tabBar.recentlyClosedTabs = [...(tabBar.recentlyClosedTabs || []), ...reopenableTabs].slice(-MAX_RECENTLY_CLOSED_TABS);
};

export const closeTabsInBar = (tabBar, tabUids, { reopenable = true } = {}) => {
  const closingTabUids = new Set(tabUids);
  const closingTabs = tabBar.tabs.filter((tab) => closingTabUids.has(tab.uid));
  if (closingTabs.length === 0) {
    return;
  }

  if (reopenable) {
    rememberClosedTabs(tabBar, closingTabs);
  }

  const nextActiveTabUid = pickActiveTabAfterClose(tabBar, closingTabUids);
  tabBar.tabs = tabBar.tabs.filter((tab) => !closingTabUids.has(tab.uid));
  tabBar.activeTabUid = nextActiveTabUid;
};

export const closeCollectionTabsInBar = (tabBar, collectionUid, { keepTabUids = [] } = {}) => {
  const keptTabUids = new Set(keepTabUids);
  const closingTabUids = tabBar.tabs
    .filter((tab) => tab.collectionUid === collectionUid && !keptTabUids.has(tab.uid))
    .map((tab) => tab.uid);

  closeTabsInBar(tabBar, closingTabUids, { reopenable: false });
  tabBar.recentlyClosedTabs = (tabBar.recentlyClosedTabs || []).filter((tab) => tab.collectionUid !== collectionUid);
};

export const removeCollectionFromBar = (tabBar, collectionUid) => {
  closeCollectionTabsInBar(tabBar, collectionUid);
  tabBar.collectionUidsWithRestoredTabs = (tabBar.collectionUidsWithRestoredTabs || []).filter((uid) => uid !== collectionUid);
};
