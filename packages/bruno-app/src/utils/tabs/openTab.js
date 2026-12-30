import { getTabType, normalizeTabType } from 'providers/ReduxStore/slices/tabs/types';
import { isApiSpecTabForPathname } from 'utils/api-specs';
import { buildTab } from './buildTab';
import { getVisibleTabs } from './visible';

const findTabWithSamePathname = (tabs, { collectionUid, pathname, type, exampleName, exampleIndex }) => {
  if (!pathname || !collectionUid || !type) {
    return null;
  }

  return tabs.find((tab) => {
    if (tab.collectionUid !== collectionUid || tab.pathname !== pathname || tab.type !== type) {
      return false;
    }

    if (type === 'response-example') {
      const hasIndexes = typeof exampleIndex === 'number' && exampleIndex >= 0 && typeof tab.exampleIndex === 'number' && tab.exampleIndex >= 0;
      return hasIndexes ? tab.exampleIndex === exampleIndex : tab.exampleName === exampleName;
    }

    return true;
  }) || null;
};

const findTabOfSameSingleton = (tabs, { collectionUid, type, mockServerUid, apiSpecPathname }) => {
  if (type === 'mock-server') {
    return mockServerUid ? tabs.find((tab) => normalizeTabType(tab.type) === 'mock-server' && tab.mockServerUid === mockServerUid) || null : null;
  }

  if (type === 'api-spec') {
    return apiSpecPathname
      ? tabs.find((tab) => tab.collectionUid === collectionUid && isApiSpecTabForPathname(tab, apiSpecPathname)) || null
      : null;
  }

  const tabType = getTabType(type);
  if (!tabType.singleton) {
    return null;
  }

  const singletonGroup = tabType.singletonGroup || type;
  return tabs.find((tab) => tab.collectionUid === collectionUid && (getTabType(tab.type).singletonGroup || tab.type) === singletonGroup) || null;
};

export const findOpenTabFor = (tabs, payload) => {
  const type = normalizeTabType(payload.type);
  return tabs.find((tab) => tab.uid === payload.uid)
    || findTabWithSamePathname(tabs, { ...payload, type })
    || findTabOfSameSingleton(tabs, { ...payload, type });
};

const placeNewPreviewTab = (tabBar, newTab) => {
  const previewIndex = tabBar.tabs.findIndex((tab) => tab.preview);
  if (previewIndex === -1) {
    tabBar.tabs.push(newTab);
    return;
  }

  const previewTab = tabBar.tabs[previewIndex];
  const previewIsVisible = getVisibleTabs(tabBar).some((tab) => tab.uid === previewTab.uid);
  if (previewIsVisible) {
    tabBar.tabs[previewIndex] = newTab;
    return;
  }

  tabBar.tabs.splice(previewIndex, 1);
  tabBar.tabs.push(newTab);
};

export const openTabInBar = (tabBar, payload) => {
  const openTab = findOpenTabFor(tabBar.tabs, payload);
  if (openTab) {
    if (normalizeTabType(openTab.type) === 'mock-server' && openTab.type !== 'mock-server') {
      openTab.type = 'mock-server';
    }
    if (payload.tabUidToFocusOnClose && payload.tabUidToFocusOnClose !== openTab.uid) {
      openTab.tabUidToFocusOnClose = payload.tabUidToFocusOnClose;
    }
    tabBar.activeTabUid = openTab.uid;
    return;
  }

  const newTab = buildTab(payload);
  if (newTab.preview) {
    placeNewPreviewTab(tabBar, newTab);
  } else {
    tabBar.tabs.push(newTab);
  }
  tabBar.activeTabUid = newTab.uid;
};
