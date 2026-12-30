import { getActiveTab, getVisibleTabs } from './visible';

const findNearestOpenTab = (tabs, anchorUid, isClosing) => {
  const anchorIndex = tabs.findIndex((tab) => tab.uid === anchorUid);
  if (anchorIndex === -1) {
    return tabs.find((tab) => !isClosing(tab)) || null;
  }

  for (let index = anchorIndex + 1; index < tabs.length; index++) {
    if (!isClosing(tabs[index])) return tabs[index];
  }
  for (let index = anchorIndex - 1; index >= 0; index--) {
    if (!isClosing(tabs[index])) return tabs[index];
  }
  return null;
};

export const pickActiveTabAfterClose = (tabBarBeforeClose, closingTabUids) => {
  const isClosing = (tab) => closingTabUids.has(tab.uid);
  const openTabs = tabBarBeforeClose.tabs.filter((tab) => !isClosing(tab));
  if (openTabs.length === 0) {
    return null;
  }

  const activeTab = getActiveTab(tabBarBeforeClose);
  if (activeTab && !isClosing(activeTab)) {
    return activeTab.uid;
  }

  const returnToUid = activeTab?.tabUidToFocusOnClose;
  if (returnToUid && openTabs.some((tab) => tab.uid === returnToUid)) {
    return returnToUid;
  }

  const visibleNeighbour = findNearestOpenTab(getVisibleTabs(tabBarBeforeClose), activeTab?.uid, isClosing);
  if (visibleNeighbour) {
    return visibleNeighbour.uid;
  }

  const barNeighbour = findNearestOpenTab(tabBarBeforeClose.tabs, activeTab?.uid, isClosing);
  return (barNeighbour || openTabs[0]).uid;
};
