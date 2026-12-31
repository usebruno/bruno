import { normalizePath } from 'utils/common/path';
import { uuid } from 'utils/common';
import { API_SPEC_TAB_TYPE, getApiSpecPathKey, getApiSpecTabUid } from 'utils/api-specs';
import { deserializeTab, findSavedActiveTab, getSavedTabsEntry } from 'utils/snapshot';
import { isBarPosition } from 'utils/snapshot/tabBar';
import { getTabType, isWorkspaceTabType } from 'providers/ReduxStore/slices/tabs/types';
import { buildTab } from './buildTab';
import { findOpenTabFor } from './openTab';
import { getWorkspaceTab } from './index';
import { isTabBarView } from './visible';

const APP_TAB_TYPES_SAVED_ON_COLLECTIONS = new Set(['preferences', 'global-environment-settings']);

export const getApiSpecPositionKey = (apiSpecPathname) => `${API_SPEC_TAB_TYPE}::${getApiSpecPathKey(apiSpecPathname)}`;

const getFileName = (pathname) => pathname.split(/[\\/]/).pop() || pathname;

const getSavedWorkspaceEntry = (workspace, snapshotLookups) => (
  workspace.pathname ? snapshotLookups?.workspacesByPath?.[normalizePath(workspace.pathname)] || null : null
);

const isFromLastSave = (savedTabsEntry, savedTabBar) => (
  isBarPosition(savedTabBar?.lastSaveNumber) && savedTabsEntry.tabsSaveNumber === savedTabBar.lastSaveNumber
);

const prepareSavedTabs = (savedTabsEntry, collection, { scratchCollectionUid, savedTabBar, isDisabledTab }) => {
  const staleExtension = collection.format === 'yml' ? /\.bru$/i : /\.ya?ml$/i;
  const hasBarPositions = isFromLastSave(savedTabsEntry, savedTabBar);
  const savedActiveTab = findSavedActiveTab(savedTabsEntry.tabs, savedTabsEntry.activeTab);

  return savedTabsEntry.tabs
    .filter((savedTab) => !(typeof savedTab.pathname === 'string' && staleExtension.test(savedTab.pathname)))
    .filter((savedTab) => !getTabType(savedTab.type).isUnknown)
    .map((savedTab) => {
      const deserializedTab = deserializeTab(savedTab, collection);
      const tab = APP_TAB_TYPES_SAVED_ON_COLLECTIONS.has(deserializedTab.type) && scratchCollectionUid
        ? buildTab({ ...getWorkspaceTab(scratchCollectionUid, deserializedTab.type), tabState: deserializedTab.tabState })
        : deserializedTab;
      if (!tab.uid) {
        tab.uid = uuid();
      }
      if (hasBarPositions && isBarPosition(savedTab.barPosition)) {
        tab.savedBarPosition = savedTab.barPosition;
      }
      return { tab, isSavedActiveTab: savedTab === savedActiveTab };
    })
    .filter(({ tab }) => !isDisabledTab(tab));
};

const buildSavedWorkspaceTabs = (workspace, scratchCollectionUid, savedWorkspaceEntry) => {
  const savedTabBar = savedWorkspaceEntry?.tabBar;
  const workspaceTabPositions = savedTabBar?.workspaceTabPositions || {};
  const withSavedPosition = (tab, positionKey) => {
    if (isBarPosition(workspaceTabPositions[positionKey])) {
      tab.savedBarPosition = workspaceTabPositions[positionKey];
    }
    return tab;
  };

  const apiSpecPathsByKey = new Map(
    (workspace.apiSpecs || [])
      .map((apiSpec) => normalizePath(apiSpec?.path))
      .filter(Boolean)
      .map((apiSpecPath) => [getApiSpecPathKey(apiSpecPath), apiSpecPath])
  );
  const apiSpecTabs = (savedWorkspaceEntry?.apiSpecTabs || []).map((savedPathname) => {
    const apiSpecPathname = apiSpecPathsByKey.get(getApiSpecPathKey(savedPathname));
    const uid = apiSpecPathname && getApiSpecTabUid(scratchCollectionUid, apiSpecPathname);
    if (!uid) {
      return null;
    }
    const tab = buildTab({ uid, collectionUid: scratchCollectionUid, type: API_SPEC_TAB_TYPE, apiSpecPathname, tabName: getFileName(apiSpecPathname) });
    return withSavedPosition(tab, getApiSpecPositionKey(apiSpecPathname));
  }).filter(Boolean);

  const workspaceTabs = (savedWorkspaceEntry?.workspaceTabs || []).filter(isWorkspaceTabType).map((type) => {
    const { getRestoredTabData } = getTabType(type).persist;
    const tabState = savedTabBar?.workspaceTabState?.[type];
    const tab = buildTab({
      ...getWorkspaceTab(scratchCollectionUid, type),
      ...(getRestoredTabData ? { data: getRestoredTabData(workspace) } : {}),
      ...(tabState ? { tabState } : {})
    });
    return withSavedPosition(tab, type);
  });

  return [...apiSpecTabs, ...workspaceTabs];
};

const compareRestoreOrder = (first, second) => {
  if (first.group !== second.group) {
    return first.group - second.group;
  }
  if (first.sortValue !== second.sortValue) {
    return first.sortValue - second.sortValue;
  }
  return first.insertionOrder - second.insertionOrder;
};

const keepOnePreview = (tabs) => {
  const lastPreviewIndex = tabs.map((tab) => Boolean(tab.preview)).lastIndexOf(true);
  return tabs.map((tab, index) => (tab.preview && index !== lastPreviewIndex ? { ...tab, preview: false } : tab));
};

const findTabNearestToPosition = (tabs, position) => {
  const positionedTabs = tabs.filter((tab) => isBarPosition(tab.savedBarPosition));
  if (!isBarPosition(position) || positionedTabs.length === 0) {
    return tabs[0] || null;
  }
  return positionedTabs.reduce((nearest, tab) => {
    const distance = Math.abs(tab.savedBarPosition - position);
    const nearestDistance = Math.abs(nearest.savedBarPosition - position);
    return distance < nearestDistance ? tab : nearest;
  });
};

const pickSavedActiveTabUid = ({ tabs, savedWorkspaceEntry, savedActiveTabUidByCollectionUid, collections, scratchCollectionUid }) => {
  const isRestored = (uid) => Boolean(uid) && tabs.some((tab) => tab.uid === uid);

  const activeCollectionPathname = savedWorkspaceEntry?.lastActiveCollectionPathname;
  if (activeCollectionPathname) {
    const activeCollection = collections.find((collection) => normalizePath(collection.pathname) === normalizePath(activeCollectionPathname));
    const uid = activeCollection && savedActiveTabUidByCollectionUid[activeCollection.uid];
    if (isRestored(uid)) {
      return uid;
    }
  }

  const activeWorkspaceTabType = savedWorkspaceEntry?.activeWorkspaceTabType;
  if (activeWorkspaceTabType && scratchCollectionUid) {
    const activeWorkspaceTab = findOpenTabFor(tabs, getWorkspaceTab(scratchCollectionUid, activeWorkspaceTabType));
    if (activeWorkspaceTab) {
      return activeWorkspaceTab.uid;
    }
  }

  const activeApiSpecTabUid = getApiSpecTabUid(scratchCollectionUid, savedWorkspaceEntry?.activeApiSpecTabPathname);
  return isRestored(activeApiSpecTabUid) ? activeApiSpecTabUid : null;
};

export const buildSavedTabBar = ({ workspace, scratchCollectionUid, collections, snapshotLookups, isDisabledTab = () => false }) => {
  const savedWorkspaceEntry = getSavedWorkspaceEntry(workspace, snapshotLookups);
  const savedTabBar = savedWorkspaceEntry?.tabBar || null;
  const restoreCandidates = [];
  const savedActiveTabUidByCollectionUid = {};
  let insertionOrder = 0;

  const addCandidate = (tab, olderSaveBlock) => {
    if (isBarPosition(tab.savedBarPosition)) {
      restoreCandidates.push({ tab, group: 0, sortValue: tab.savedBarPosition, insertionOrder: insertionOrder++ });
    } else if (olderSaveBlock !== null) {
      restoreCandidates.push({ tab, group: 1, sortValue: olderSaveBlock, insertionOrder: insertionOrder++ });
    } else {
      restoreCandidates.push({ tab, group: 2, sortValue: 0, insertionOrder: insertionOrder++ });
    }
  };

  collections.forEach((collection, collectionIndex) => {
    const savedTabsEntry = getSavedTabsEntry(collection.pathname, snapshotLookups, workspace.pathname || null);
    if (!savedTabsEntry) {
      return;
    }
    const olderSaveBlock = isFromLastSave(savedTabsEntry, savedTabBar) ? null : collectionIndex;
    prepareSavedTabs(savedTabsEntry, collection, { scratchCollectionUid, savedTabBar, isDisabledTab }).forEach(({ tab, isSavedActiveTab }) => {
      addCandidate(tab, olderSaveBlock);
      if (isSavedActiveTab) {
        savedActiveTabUidByCollectionUid[collection.uid] = tab.uid;
      }
    });
  });

  if (scratchCollectionUid) {
    buildSavedWorkspaceTabs(workspace, scratchCollectionUid, savedWorkspaceEntry).forEach((tab) => addCandidate(tab, null));
  }

  const orderedTabs = [];
  restoreCandidates.sort(compareRestoreOrder).forEach(({ tab }) => {
    if (!findOpenTabFor(orderedTabs, tab)) {
      orderedTabs.push(tab);
    }
  });
  let tabs = keepOnePreview(orderedTabs);

  let activeTabUid = pickSavedActiveTabUid({ tabs, savedWorkspaceEntry, savedActiveTabUidByCollectionUid, collections, scratchCollectionUid });
  const isActiveTabAFallback = !activeTabUid;
  if (!activeTabUid && tabs.length > 0) {
    activeTabUid = findTabNearestToPosition(tabs, savedTabBar?.activeTabPosition).uid;
  }
  if (tabs.length === 0 && !savedTabBar && scratchCollectionUid) {
    const overviewTab = buildTab(getWorkspaceTab(scratchCollectionUid, 'workspaceOverview'));
    tabs = [overviewTab];
    activeTabUid = overviewTab.uid;
  }

  return {
    tabs,
    activeTabUid,
    fallbackActiveTabUid: isActiveTabAFallback ? activeTabUid : null,
    collectionUidsWithRestoredTabs: collections.map((collection) => collection.uid),
    tabBarView: isTabBarView(savedTabBar?.tabBarView) ? savedTabBar.tabBarView : null
  };
};

export const buildSavedTabsOfCollection = ({ workspace, scratchCollectionUid, collection, snapshotLookups, isDisabledTab = () => false, strictWorkspaceScope = false }) => {
  const savedTabsEntry = getSavedTabsEntry(collection.pathname, snapshotLookups, workspace.pathname || null, strictWorkspaceScope);
  if (!savedTabsEntry) {
    return { tabs: [], savedActiveTabUid: null };
  }

  const savedTabBar = getSavedWorkspaceEntry(workspace, snapshotLookups)?.tabBar || null;
  const preparedTabs = prepareSavedTabs(savedTabsEntry, collection, { scratchCollectionUid, savedTabBar, isDisabledTab });
  return {
    tabs: keepOnePreview(preparedTabs.map(({ tab }) => tab)),
    savedActiveTabUid: preparedTabs.find(({ isSavedActiveTab }) => isSavedActiveTab)?.tab.uid || null
  };
};
