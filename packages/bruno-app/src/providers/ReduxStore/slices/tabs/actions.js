import { isDisabledMockServerTab } from 'providers/ReduxStore/slices/mock-server/actions';
import { normalizePath } from 'utils/common/path';
import { hydrateSnapshotLookups } from 'utils/snapshot';
import { getWorkspaceTab } from 'utils/tabs';
import { buildSavedTabBar, buildSavedTabsOfCollection } from 'utils/tabs/restore';
import { selectActiveWorkspace } from 'src/selectors/collections';
import { addTab, mergeSavedTabs, restoreTabBar } from './index';

export const openAppTab = (type, { tabState } = {}) => (dispatch, getState) => {
  const state = getState();
  const scratchCollectionUid = selectActiveWorkspace(state)?.scratchCollectionUid;
  if (!scratchCollectionUid) {
    return null;
  }

  dispatch(addTab({
    ...getWorkspaceTab(scratchCollectionUid, type),
    tabUidToFocusOnClose: state.tabs.activeTabUid,
    ...(tabState ? { tabState } : {})
  }));
  return getState().tabs.activeTabUid;
};

let restoreSession = null;

export const restoreSavedTabBar = ({ workspace, scratchCollectionUid, collections, snapshotLookups }) => (dispatch, getState) => {
  const savedTabBar = buildSavedTabBar({
    workspace,
    scratchCollectionUid,
    collections,
    snapshotLookups,
    isDisabledTab: (tab) => isDisabledMockServerTab(getState(), tab)
  });

  restoreSession = {
    workspaceUid: workspace.uid,
    snapshotLookups,
    fallbackActiveTabUid: savedTabBar.fallbackActiveTabUid
  };
  dispatch(restoreTabBar(savedTabBar));
};

const getSnapshotLookupsForWorkspace = async (workspaceUid, getState) => {
  const isDuringRestoreHydration = restoreSession?.workspaceUid === workspaceUid
    && getState().app.snapshotHydration?.workspaceUid === workspaceUid;
  if (isDuringRestoreHydration) {
    return restoreSession.snapshotLookups;
  }
  const snapshot = await window.ipcRenderer.invoke('renderer:snapshot:get').catch(() => null);
  return hydrateSnapshotLookups(snapshot || {});
};

export const mergeSavedTabsOfCollection = (collection, { strictWorkspaceScope = false } = {}) => async (dispatch, getState) => {
  const workspace = selectActiveWorkspace(getState());
  const tabsState = getState().tabs;
  if (!workspace || !collection?.pathname || !tabsState.hasRestoredSavedTabs || tabsState.collectionUidsWithRestoredTabs?.includes(collection.uid)) {
    return;
  }

  const snapshotLookups = await getSnapshotLookupsForWorkspace(workspace.uid, getState);
  if (selectActiveWorkspace(getState())?.uid !== workspace.uid) {
    return;
  }

  const { tabs, savedActiveTabUid } = buildSavedTabsOfCollection({
    workspace,
    scratchCollectionUid: workspace.scratchCollectionUid,
    collection,
    snapshotLookups,
    isDisabledTab: (tab) => isDisabledMockServerTab(getState(), tab),
    strictWorkspaceScope
  });

  const snapshotHydration = getState().app.snapshotHydration;
  const isSavedActiveCollection = snapshotHydration?.workspaceUid === workspace.uid
    && Boolean(snapshotHydration.activeCollectionPathname)
    && normalizePath(snapshotHydration.activeCollectionPathname) === normalizePath(collection.pathname);
  const activeTabUid = getState().tabs.activeTabUid;
  const isStillOnFallbackTab = !activeTabUid || activeTabUid === restoreSession?.fallbackActiveTabUid;
  const shouldFocusSavedActiveTab = isSavedActiveCollection && isStillOnFallbackTab && Boolean(savedActiveTabUid);
  if (shouldFocusSavedActiveTab && restoreSession) {
    restoreSession = { ...restoreSession, fallbackActiveTabUid: null };
  }

  dispatch(mergeSavedTabs({
    collectionUid: collection.uid,
    tabs,
    activeTabUid: shouldFocusSavedActiveTab ? savedActiveTabUid : null
  }));
};
