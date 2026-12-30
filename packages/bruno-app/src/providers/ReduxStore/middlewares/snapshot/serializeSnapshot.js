import {
  shouldExcludeTab,
  serializeTab,
  serializeActiveTab,
  getCollectionEnvironmentPath,
  hydrateSnapshotLookups,
  WORKSPACE_TAB_TYPES
} from 'utils/snapshot';
import { normalizePath } from 'utils/common/path';
import { API_SPEC_TAB_TYPE } from 'utils/api-specs';
import { getApiSpecPositionKey } from 'utils/tabs/restore';

const ENVIRONMENT_TAB_TYPES = ['global-environment-settings', 'workspaceEnvironments'];

const buildTabBarSnapshot = ({ tabs, scratchCollectionUid, existingTabBar }) => {
  const workspaceTabPositions = {};
  const workspaceTabState = {};
  tabs.tabs.forEach((tab, barPosition) => {
    if (tab.collectionUid !== scratchCollectionUid) {
      return;
    }
    if (WORKSPACE_TAB_TYPES.has(tab.type)) {
      workspaceTabPositions[tab.type] = barPosition;
      if (ENVIRONMENT_TAB_TYPES.includes(tab.type) && tab.tabState?.environment?.tab) {
        workspaceTabState[tab.type] = { environment: { tab: tab.tabState.environment.tab } };
      }
    } else if (tab.type === API_SPEC_TAB_TYPE && tab.apiSpecPathname) {
      workspaceTabPositions[getApiSpecPositionKey(tab.apiSpecPathname)] = barPosition;
    }
  });

  const activeTabPosition = tabs.tabs.findIndex((tab) => tab.uid === tabs.activeTabUid);
  const tabBar = {
    ...existingTabBar,
    workspaceTabPositions,
    workspaceTabState,
    lastSaveNumber: (existingTabBar?.lastSaveNumber ?? 0) + 1,
    tabBarView: tabs.tabBarView,
    activeTabPosition
  };
  if (activeTabPosition === -1) {
    delete tabBar.activeTabPosition;
  }
  return tabBar;
};

const { ipcRenderer } = window;

const COLLECTION_SORT_ORDER_BY_WORKSPACE_SORTING = {
  default: 'default',
  alphabetical: 'alphabetical',
  reverseAlphabetical: 'reverseAlphabetical'
};

const normalizeCollectionSortOrder = (sortOrder) => {
  return COLLECTION_SORT_ORDER_BY_WORKSPACE_SORTING[sortOrder] || 'default';
};

const normalizeWorkspaceSorting = (sorting) => {
  return COLLECTION_SORT_ORDER_BY_WORKSPACE_SORTING[sorting] || 'default';
};

const getWorkspaceCollectionSnapshotKey = (workspacePathname, collectionPathname) => {
  const normalizedCollectionPathname = normalizePath(collectionPathname);
  if (!normalizedCollectionPathname) {
    return '';
  }

  return `${normalizePath(workspacePathname || '')}::${normalizedCollectionPathname}`;
};

const shouldPreserveCollectionEnvironmentInSnapshot = ({
  collection,
  environmentPathFromRedux,
  selectedEnvironmentFromRedux,
  existingEnvironmentPath,
  existingSelectedEnvironment
}) => {
  const hasAuthoritativeReduxEnvironment = Boolean(
    selectedEnvironmentFromRedux || environmentPathFromRedux
  );

  if (hasAuthoritativeReduxEnvironment) {
    return false;
  }

  const hasExistingSnapshotEnvironment = Boolean(
    existingEnvironmentPath || existingSelectedEnvironment
  );

  if (!hasExistingSnapshotEnvironment) {
    return false;
  }

  const isCollectionEnvironmentHydrated = collection.mountStatus === 'mounted'
    && Array.isArray(collection.environments)
    && collection.environments.length > 0;

  return collection.mountStatus !== 'mounted' || !isCollectionEnvironmentHydrated;
};

/**
 * Serialize the current app state into a snapshot format.
 * Persists array-based schema and supports lookup hydration.
 */
export const serializeSnapshot = async (state, options = {}) => {
  const { getExistingSnapshot } = options;
  const { workspaces, collections, tabs, logs, globalEnvironments } = state;
  const activeWorkspaceCollectionSortOrder = normalizeCollectionSortOrder(collections.collectionSortOrder);

  let existingSnapshot = null;
  try {
    if (typeof getExistingSnapshot === 'function') {
      existingSnapshot = await getExistingSnapshot();
    } else {
      existingSnapshot = await ipcRenderer.invoke('renderer:snapshot:get');
    }
  } catch (err) {
    // Ignore - will create fresh snapshot
  }

  const existingSnapshotLookups = hydrateSnapshotLookups(existingSnapshot || {});

  const scratchCollectionUids = new Set(
    (workspaces.workspaces || [])
      .map((w) => w.scratchCollectionUid)
      .filter(Boolean)
  );

  const activeWorkspace = workspaces.workspaces.find(
    (w) => w.uid === workspaces.activeWorkspaceUid
  );

  const activeWorkspaceCollectionPaths = new Set(
    (activeWorkspace?.collections || [])
      .map((collection) => collection?.path)
      .filter(Boolean)
      .map((collectionPath) => normalizePath(collectionPath))
  );

  const isTabBarOfActiveWorkspaceRestored = Boolean(activeWorkspace)
    && tabs.onScreenWorkspaceUid === activeWorkspace.uid
    && Boolean(tabs.hasRestoredSavedTabs);
  const collectionUidsWithRestoredTabs = new Set(isTabBarOfActiveWorkspaceRestored ? tabs.collectionUidsWithRestoredTabs || [] : []);
  const barPositionByTabUid = new Map((tabs.tabs || []).map((tab, barPosition) => [tab.uid, barPosition]));
  const tabsByCollectionUid = new Map();
  (tabs.tabs || []).forEach((tab) => {
    if (!tabsByCollectionUid.has(tab.collectionUid)) {
      tabsByCollectionUid.set(tab.collectionUid, []);
    }
    tabsByCollectionUid.get(tab.collectionUid).push(tab);
  });
  let activeWorkspaceTabBar = null;

  const existingDevTools = existingSnapshot?.extras?.devTools ?? {};
  const resolvedDevToolsActiveTab = logs.activeTab ?? existingDevTools.activeTab ?? 'terminal';
  const existingDevToolsTabs = existingDevTools.tabs || {};

  const snapshot = {
    activeWorkspacePath: activeWorkspace?.pathname || null,
    extras: {
      devTools: {
        open: logs.isConsoleOpen,
        activeTab: resolvedDevToolsActiveTab,
        tabs: {
          ...existingDevToolsTabs,
          [resolvedDevToolsActiveTab]: existingDevToolsTabs[resolvedDevToolsActiveTab] ?? {}
        }
      },
      sidebar: {
        width: state.app.leftSidebarWidth,
        collapsed: state.app.sidebarCollapsed
      }
    },
    workspaces: [],
    collections: []
  };

  const serializedCollectionKeys = new Set();

  (workspaces.workspaces || []).forEach((workspace) => {
    if (!workspace.pathname) return;

    const workspaceCollectionPaths = (workspace.collections || []).map((c) => c.path).filter(Boolean);
    const normalizedWorkspacePaths = workspaceCollectionPaths.map((p) => normalizePath(p));
    const isActiveWorkspace = workspace.uid === workspaces.activeWorkspaceUid;
    const existingWorkspace = existingSnapshotLookups.workspacesByPath[normalizePath(workspace.pathname)];

    let lastActiveCollectionPathname = null;
    let activeWorkspaceTabType = null;
    let apiSpecTabs = [];
    let activeApiSpecTabPathname = null;
    let workspaceTabs = [];
    let tabBar = existingWorkspace?.tabBar || null;

    if (isActiveWorkspace && isTabBarOfActiveWorkspaceRestored) {
      const activeTab = tabs.tabs.find((t) => t.uid === tabs.activeTabUid);
      const activeCollection = activeTab
        ? (collections.collections || []).find((c) => c.uid === activeTab.collectionUid)
        : null;
      const normalizedPathname = activeCollection?.pathname ? normalizePath(activeCollection.pathname) : null;

      lastActiveCollectionPathname = normalizedPathname && normalizedWorkspacePaths.includes(normalizedPathname)
        ? normalizedPathname
        : null;

      if (
        activeTab
        && workspace.scratchCollectionUid
        && activeTab.collectionUid === workspace.scratchCollectionUid
        && WORKSPACE_TAB_TYPES.has(activeTab.type)
      ) {
        activeWorkspaceTabType = activeTab.type;
      }

      if (workspace.scratchCollectionUid) {
        workspaceTabs = tabs.tabs
          .filter((t) => t.collectionUid === workspace.scratchCollectionUid && WORKSPACE_TAB_TYPES.has(t.type))
          .map((t) => t.type);

        apiSpecTabs = tabs.tabs
          .filter((t) => (
            t.collectionUid === workspace.scratchCollectionUid
            && t.type === API_SPEC_TAB_TYPE
            && t.apiSpecPathname
          ))
          .map((t) => normalizePath(t.apiSpecPathname));

        if (
          activeTab
          && activeTab.collectionUid === workspace.scratchCollectionUid
          && activeTab.type === API_SPEC_TAB_TYPE
          && activeTab.apiSpecPathname
        ) {
          activeApiSpecTabPathname = normalizePath(activeTab.apiSpecPathname);
        }
      }

      tabBar = buildTabBarSnapshot({ tabs, scratchCollectionUid: workspace.scratchCollectionUid, existingTabBar: existingWorkspace?.tabBar });
      activeWorkspaceTabBar = tabBar;
    } else {
      lastActiveCollectionPathname = existingWorkspace?.lastActiveCollectionPathname || null;
      activeWorkspaceTabType = existingWorkspace?.activeWorkspaceTabType || null;
      apiSpecTabs = existingWorkspace?.apiSpecTabs || [];
      activeApiSpecTabPathname = existingWorkspace?.activeApiSpecTabPathname || null;
      workspaceTabs = existingWorkspace?.workspaceTabs || [];
    }

    const workspaceSorting = isActiveWorkspace
      ? activeWorkspaceCollectionSortOrder
      : normalizeWorkspaceSorting(existingWorkspace?.sorting);

    snapshot.workspaces.push({
      pathname: workspace.pathname,
      environment: '',
      lastActiveCollectionPathname,
      sorting: workspaceSorting,
      activeWorkspaceTabType,
      apiSpecTabs,
      activeApiSpecTabPathname,
      workspaceTabs,
      ...(tabBar ? { tabBar } : {}),
      collections: [...workspaceCollectionPaths]
    });
  });

  (collections.collections || []).forEach((collection) => {
    if (!collection.pathname || scratchCollectionUids.has(collection.uid)) {
      return;
    }

    const normalizedPath = normalizePath(collection.pathname);

    if (activeWorkspace && !activeWorkspaceCollectionPaths.has(normalizedPath)) {
      return;
    }

    const workspacePathname = activeWorkspace?.pathname || '';
    const collectionSnapshotKey = getWorkspaceCollectionSnapshotKey(workspacePathname, collection.pathname);
    const existingCollection = (collectionSnapshotKey && existingSnapshotLookups.collectionsByWorkspaceAndPath?.[collectionSnapshotKey])
      || existingSnapshotLookups.collectionsByPath?.[normalizedPath]
      || null;
    if (collectionSnapshotKey) {
      serializedCollectionKeys.add(collectionSnapshotKey);
    }

    const transientDirectory = collections.tempDirectories?.[collection.uid];
    const existingTabsEntry = collectionSnapshotKey ? existingSnapshotLookups.tabsByWorkspaceAndCollectionPath?.[collectionSnapshotKey] : null;
    const writesTabsFromMemory = collectionUidsWithRestoredTabs.has(collection.uid) || !existingTabsEntry;

    let collectionTabs = existingTabsEntry?.tabs || [];
    let activeTabOfCollection = existingTabsEntry?.activeTab || null;
    let tabsSaveNumber = existingTabsEntry?.tabsSaveNumber ?? null;
    if (writesTabsFromMemory) {
      const savedTabsOfCollection = (tabsByCollectionUid.get(collection.uid) || []).filter((t) => !shouldExcludeTab(t, transientDirectory));
      collectionTabs = savedTabsOfCollection.map((t) => serializeTab(t, collection, {
        barPosition: activeWorkspaceTabBar ? barPositionByTabUid.get(t.uid) : undefined
      }));
      activeTabOfCollection = serializeActiveTab(savedTabsOfCollection.find((t) => t.uid === tabs.activeTabUid), collection);
      tabsSaveNumber = activeWorkspaceTabBar ? activeWorkspaceTabBar.lastSaveNumber : null;
    }

    const selectedEnvironment = (collection.environments || []).find((env) => env.uid === collection.activeEnvironmentUid);
    const environmentPathFromRedux = getCollectionEnvironmentPath(collection, selectedEnvironment, '');
    const selectedEnvironmentFromRedux = selectedEnvironment?.name || '';
    const existingEnvironmentPath = existingCollection?.environment?.collection || existingCollection?.environmentPath || '';
    const existingSelectedEnvironment = existingCollection?.selectedEnvironment || '';
    const shouldPreserveExistingEnvironment = shouldPreserveCollectionEnvironmentInSnapshot({
      collection,
      environmentPathFromRedux,
      selectedEnvironmentFromRedux,
      existingEnvironmentPath,
      existingSelectedEnvironment
    });
    const environmentPath = shouldPreserveExistingEnvironment ? existingEnvironmentPath : environmentPathFromRedux;
    const selectedEnvironmentName = shouldPreserveExistingEnvironment
      ? existingSelectedEnvironment
      : selectedEnvironmentFromRedux;

    snapshot.collections.push({
      pathname: collection.pathname,
      workspacePathname,
      environment: {
        collection: environmentPath,
        global: globalEnvironments.activeGlobalEnvironmentUid || ''
      },
      environmentPath,
      selectedEnvironment: selectedEnvironmentName,
      isOpen: !collection.collapsed,
      isMounted: collection.mountStatus === 'mounted',
      ...(tabsSaveNumber !== null ? { tabsSaveNumber } : {}),
      activeTab: activeTabOfCollection,
      tabs: collectionTabs
    });
  });

  const existingCollections = Object.values(existingSnapshotLookups.collectionsByWorkspaceAndPath || {});
  const fallbackCollections = Object.values(existingSnapshotLookups.collectionsByPath || {});

  (existingCollections.length > 0 ? existingCollections : fallbackCollections).forEach((existingCollection) => {
    const normalizedPath = normalizePath(existingCollection.pathname || '');
    const workspacePathname = existingCollection.workspacePathname || '';
    const collectionSnapshotKey = getWorkspaceCollectionSnapshotKey(workspacePathname, existingCollection.pathname);
    const isSerializedCollection = collectionSnapshotKey && serializedCollectionKeys.has(collectionSnapshotKey);

    if (!normalizedPath || isSerializedCollection) {
      return;
    }

    const existingTabs = (collectionSnapshotKey && existingSnapshotLookups.tabsByWorkspaceAndCollectionPath?.[collectionSnapshotKey])
      || existingSnapshotLookups.tabsByCollectionPath?.[normalizedPath];

    snapshot.collections.push({
      pathname: existingCollection.pathname,
      workspacePathname,
      environment: {
        collection: existingCollection.environment?.collection || existingCollection.environmentPath || '',
        global: existingCollection.environment?.global || ''
      },
      environmentPath: existingCollection.environment?.collection || existingCollection.environmentPath || '',
      selectedEnvironment: existingCollection.selectedEnvironment || '',
      isOpen: typeof existingCollection.isOpen === 'boolean' ? existingCollection.isOpen : false,
      isMounted: typeof existingCollection.isMounted === 'boolean' ? existingCollection.isMounted : false,
      ...(Number.isInteger(existingTabs?.tabsSaveNumber) ? { tabsSaveNumber: existingTabs.tabsSaveNumber } : {}),
      activeTab: existingTabs?.activeTab || existingCollection.activeTab || null,
      tabs: Array.isArray(existingTabs?.tabs)
        ? existingTabs.tabs
        : (Array.isArray(existingCollection.tabs) ? existingCollection.tabs : [])
    });
  });

  return snapshot;
};

export { shouldPreserveCollectionEnvironmentInSnapshot };
