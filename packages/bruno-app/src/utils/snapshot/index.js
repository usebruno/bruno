import { findItemInCollection, findItemInCollectionByPathname } from 'utils/collections';
import path, { normalizePath } from 'utils/common/path';
import { uuid } from 'utils/common';

const normalizeTabType = (type) => {
  if (type === 'mock-server-dashboard' || type === 'mocker') {
    return 'mock-server';
  }

  return type;
};

const isObject = (value) => value && typeof value === 'object' && !Array.isArray(value);

const REQUEST_TAB_TYPES = new Set(['http-request', 'graphql-request', 'grpc-request', 'ws-request']);
const SINGLETON_TAB_TYPES = new Set([
  'collection-runner',
  'collection-settings',
  'collection-overview',
  'environment-settings',
  'global-environment-settings',
  'preferences',
  'workspaceOverview',
  'workspaceEnvironments',
  'openapi-sync',
  'openapi-spec',
  'mock-server'
]);

const NON_REPLACEABLE_SINGLETON_TAB_TYPES = new Set([
  'collection-runner',
  'openapi-sync',
  'openapi-spec',
  'mock-server'
]);

const IGNORED_TAB_TYPES = new Set([
  'v4-migration',
  'changelog',
  'variables'
]);

export const WORKSPACE_TAB_UID_SUFFIX_BY_TYPE = {
  workspaceOverview: 'overview',
  workspaceEnvironments: 'environments'
};

export const WORKSPACE_TAB_TYPES = new Set(Object.keys(WORKSPACE_TAB_UID_SUFFIX_BY_TYPE));

export const SAVE_TRIGGERS = new Map([
  ['app/setSnapshotReady', null],
  ['app/toggleSidebarCollapse', null],
  ['app/updateLeftSidebarWidth', null],
  ['tabs/addTab', null],
  ['tabs/closeTabs', null],
  ['tabs/focusTab', null],
  ['tabs/closeAllCollectionTabs', null],
  ['tabs/reorderTabs', null],
  ['tabs/makeTabPermanent', null],
  ['tabs/updateRequestPaneTab', null],
  ['tabs/updateRequestPaneTabWidth', null],
  ['tabs/updateRequestPaneTabHeight', null],
  ['tabs/updateResponsePaneTab', null],
  ['tabs/updateResponsePaneScrollPosition', null],
  ['tabs/updateResponseFormat', null],
  ['tabs/updateResponseViewTab', null],
  ['tabs/updateScriptPaneTab', null],
  ['tabs/updateRequestBodyScrollPosition', null],
  ['workspaces/setActiveWorkspace', null],
  ['collections/selectEnvironment', null],
  ['collections/sortCollections', null],
  ['collections/updateCollectionMountStatus', null],
  ['collections/toggleCollection', null],
  ['collections/expandCollection', null],
  ['logs/openConsole', null],
  ['logs/closeConsole', null],
  ['logs/setActiveTab', null]
]);

export const isRequestTab = (type) => REQUEST_TAB_TYPES.has(type);

const isIgnoredTab = (tab) => IGNORED_TAB_TYPES.has(tab?.type);

const isIgnoredActiveTab = (activeTab) => activeTab?.accessor === 'type' && IGNORED_TAB_TYPES.has(activeTab.value);

// Strip ignored tab types from a snapshot read on any path (lookups or ipc fallback),
// including an active tab that points at one.
const sanitizeSnapshotTabs = (tabsSnapshot) => {
  if (!tabsSnapshot || !Array.isArray(tabsSnapshot.tabs)) {
    return tabsSnapshot;
  }

  return {
    ...tabsSnapshot,
    activeTab: isIgnoredActiveTab(tabsSnapshot.activeTab) ? null : tabsSnapshot.activeTab,
    tabs: tabsSnapshot.tabs.filter((tab) => !isIgnoredTab(tab))
  };
};

export const shouldExcludeTab = (tab, transientDirectory) => {
  return IGNORED_TAB_TYPES.has(tab?.type)
    || (transientDirectory && tab.pathname?.startsWith(transientDirectory));
};

const normalizeSnapshotPathRef = (value) => {
  if (typeof value !== 'string' || value.length === 0) {
    return null;
  }

  return value.replace(/\\/g, '/').replace(/\/+$/, '');
};

const getWorkspaceCollectionSnapshotKey = (workspacePathname, collectionPathname) => {
  const normalizedCollectionPathname = normalizePath(collectionPathname);
  if (!normalizedCollectionPathname) {
    return '';
  }

  return `${normalizePath(workspacePathname || '')}::${normalizedCollectionPathname}`;
};

const isCollectionSharedAcrossWorkspaces = (snapshotLookups = {}, collectionPathname) => {
  const normalizedCollectionPathname = normalizePath(collectionPathname);
  if (!normalizedCollectionPathname) {
    return false;
  }

  return snapshotLookups?.sharedCollectionPathnames?.has(normalizedCollectionPathname) ?? false;
};

const normalizeCollectionSnapshotEntry = (pathname, entry = {}, tabsEntry = {}) => {
  const environment = isObject(entry.environment) ? entry.environment : {};
  const fallbackEnvironmentPath = entry.environmentPath ?? entry.selectedEnvironment;

  const collectionEnvironmentPath = typeof environment.collection === 'string'
    ? environment.collection
    : (typeof fallbackEnvironmentPath === 'string' ? fallbackEnvironmentPath : '');

  return {
    pathname,
    workspacePathname: typeof entry.workspacePathname === 'string' ? entry.workspacePathname : '',
    environment: {
      collection: collectionEnvironmentPath,
      global: typeof environment.global === 'string' ? environment.global : ''
    },
    environmentPath: typeof entry.environmentPath === 'string' ? entry.environmentPath : collectionEnvironmentPath,
    selectedEnvironment: typeof entry.selectedEnvironment === 'string' ? entry.selectedEnvironment : '',
    isOpen: typeof entry.isOpen === 'boolean' ? entry.isOpen : false,
    isMounted: typeof entry.isMounted === 'boolean' ? entry.isMounted : false,
    activeTab: tabsEntry.activeTab ?? entry.activeTab ?? null,
    tabs: Array.isArray(tabsEntry.tabs)
      ? tabsEntry.tabs.filter((tab) => isObject(tab) && !isIgnoredTab(tab))
      : (Array.isArray(entry.tabs) ? entry.tabs.filter((tab) => isObject(tab) && !isIgnoredTab(tab)) : [])
  };
};

const normalizeWorkspaceSnapshotEntry = (pathname, entry = {}) => {
  const collections = Array.isArray(entry.collections) ? entry.collections.filter((collectionPathname) => typeof collectionPathname === 'string') : [];

  return {
    pathname,
    lastActiveCollectionPathname: typeof entry.lastActiveCollectionPathname === 'string'
      ? entry.lastActiveCollectionPathname
      : null,
    sorting: typeof entry.sorting === 'string' ? entry.sorting : 'default',
    activeWorkspaceTabType: WORKSPACE_TAB_TYPES.has(entry.activeWorkspaceTabType)
      ? entry.activeWorkspaceTabType
      : null,
    apiSpecTabs: Array.isArray(entry.apiSpecTabs)
      ? entry.apiSpecTabs.map((pathname) => normalizePath(pathname)).filter(Boolean)
      : [],
    activeApiSpecTabPathname: typeof entry.activeApiSpecTabPathname === 'string'
      ? normalizePath(entry.activeApiSpecTabPathname) || null
      : null,
    workspaceTabs: Array.isArray(entry.workspaceTabs)
      ? entry.workspaceTabs.filter((type) => WORKSPACE_TAB_TYPES.has(type))
      : [],
    collections
  };
};

export const hydrateSnapshotLookups = (snapshot = {}) => {
  const collectionsByPath = {};
  const tabsByCollectionPath = {};
  const collectionsByWorkspaceAndPath = {};
  const tabsByWorkspaceAndCollectionPath = {};
  const workspacesByPath = {};

  if (Array.isArray(snapshot.collections)) {
    const activeWorkspacePath = typeof snapshot.activeWorkspacePath === 'string'
      ? normalizePath(snapshot.activeWorkspacePath)
      : '';

    snapshot.collections.forEach((collectionEntry) => {
      if (!isObject(collectionEntry) || typeof collectionEntry.pathname !== 'string') {
        return;
      }

      const collection = normalizeCollectionSnapshotEntry(collectionEntry.pathname, collectionEntry);
      const normalizedCollectionPathname = normalizePath(collection.pathname);
      if (!normalizedCollectionPathname) {
        return;
      }

      const workspacePathname = typeof collection.workspacePathname === 'string' ? collection.workspacePathname : '';
      const collectionLookupEntry = {
        pathname: collection.pathname,
        workspacePathname,
        environment: collection.environment,
        environmentPath: collection.environmentPath,
        selectedEnvironment: collection.selectedEnvironment,
        isOpen: collection.isOpen,
        isMounted: collection.isMounted
      };
      const tabsEntry = {
        pathname: collection.pathname,
        activeTab: collection.activeTab,
        tabs: collection.tabs
      };

      const existing = collectionsByPath[normalizedCollectionPathname];
      const incomingIsActive = Boolean(
        activeWorkspacePath && normalizePath(workspacePathname) === activeWorkspacePath
      );
      const existingIsActive = Boolean(
        existing && activeWorkspacePath && normalizePath(existing.workspacePathname || '') === activeWorkspacePath
      );
      const shouldWritePath = !existing
        || (incomingIsActive && !existingIsActive)
        || (incomingIsActive && existingIsActive && Boolean(collection.selectedEnvironment || collection.environment?.collection))
        || (!incomingIsActive && !existingIsActive);

      if (shouldWritePath) {
        collectionsByPath[normalizedCollectionPathname] = collectionLookupEntry;
        tabsByCollectionPath[normalizedCollectionPathname] = tabsEntry;
      }

      const workspaceCollectionKey = getWorkspaceCollectionSnapshotKey(
        collection.workspacePathname,
        collection.pathname
      );
      if (workspaceCollectionKey) {
        collectionsByWorkspaceAndPath[workspaceCollectionKey] = collectionLookupEntry;
        tabsByWorkspaceAndCollectionPath[workspaceCollectionKey] = {
          ...tabsEntry,
          workspacePathname
        };
      }
    });
  }

  const collectionWorkspaceCounts = new Map();

  if (Array.isArray(snapshot.workspaces)) {
    snapshot.workspaces.forEach((workspaceEntry) => {
      if (!isObject(workspaceEntry) || typeof workspaceEntry.pathname !== 'string') {
        return;
      }

      const workspace = normalizeWorkspaceSnapshotEntry(workspaceEntry.pathname, workspaceEntry);
      const normalizedWorkspacePath = normalizePath(workspace.pathname);
      if (!normalizedWorkspacePath) {
        return;
      }

      workspacesByPath[normalizedWorkspacePath] = {
        pathname: workspace.pathname,
        lastActiveCollectionPathname: workspace.lastActiveCollectionPathname,
        sorting: workspace.sorting,
        activeWorkspaceTabType: workspace.activeWorkspaceTabType,
        apiSpecTabs: workspace.apiSpecTabs,
        activeApiSpecTabPathname: workspace.activeApiSpecTabPathname,
        workspaceTabs: workspace.workspaceTabs,
        collections: workspace.collections
      };

      workspace.collections.forEach((collectionPathname) => {
        const normalizedCollectionPath = normalizePath(collectionPathname);
        if (!normalizedCollectionPath) {
          return;
        }

        if (collectionsByPath[normalizedCollectionPath]) {
          collectionsByPath[normalizedCollectionPath] = {
            ...collectionsByPath[normalizedCollectionPath],
            workspacePathname: workspace.pathname
          };
        }

        collectionWorkspaceCounts.set(
          normalizedCollectionPath,
          (collectionWorkspaceCounts.get(normalizedCollectionPath) || 0) + 1
        );
      });
    });
  }

  const sharedCollectionPathnames = new Set();
  collectionWorkspaceCounts.forEach((count, normalizedPath) => {
    if (count > 1) sharedCollectionPathnames.add(normalizedPath);
  });

  return {
    collectionsByPath,
    tabsByCollectionPath,
    collectionsByWorkspaceAndPath,
    tabsByWorkspaceAndCollectionPath,
    hasWorkspaceScopedTabs: Object.keys(tabsByWorkspaceAndCollectionPath).length > 0,
    sharedCollectionPathnames,
    workspacesByPath
  };
};

const getTabsSnapshotFromLookups = (
  collectionPathname,
  snapshotLookups = {},
  workspacePathname = null,
  strictWorkspaceScope = false
) => {
  const normalizedPathname = normalizePath(collectionPathname);
  if (!normalizedPathname) {
    return null;
  }

  if (workspacePathname) {
    const workspaceCollectionKey = getWorkspaceCollectionSnapshotKey(workspacePathname, collectionPathname);
    const workspaceTabsEntry = snapshotLookups?.tabsByWorkspaceAndCollectionPath?.[workspaceCollectionKey];
    if (workspaceTabsEntry) {
      return {
        activeTab: workspaceTabsEntry.activeTab,
        tabs: Array.isArray(workspaceTabsEntry.tabs) ? workspaceTabsEntry.tabs : []
      };
    }

    if (strictWorkspaceScope) {
      return {
        activeTab: null,
        tabs: []
      };
    }

    if (snapshotLookups?.hasWorkspaceScopedTabs) {
      return {
        activeTab: null,
        tabs: []
      };
    }

    if (isCollectionSharedAcrossWorkspaces(snapshotLookups, collectionPathname)) {
      return {
        activeTab: null,
        tabs: []
      };
    }
  }

  const tabsEntry = snapshotLookups?.tabsByCollectionPath?.[normalizedPathname];
  if (!tabsEntry) {
    return null;
  }

  return {
    activeTab: tabsEntry.activeTab,
    tabs: Array.isArray(tabsEntry.tabs) ? tabsEntry.tabs : []
  };
};

export const getCollectionSnapshotFromLookups = (collectionPathname, snapshotLookups = {}, workspacePathname = null) => {
  const normalizedPathname = normalizePath(collectionPathname);
  if (!normalizedPathname) {
    return null;
  }

  if (workspacePathname) {
    const workspaceCollectionKey = getWorkspaceCollectionSnapshotKey(workspacePathname, collectionPathname);
    const workspaceCollectionEntry = snapshotLookups?.collectionsByWorkspaceAndPath?.[workspaceCollectionKey];
    if (workspaceCollectionEntry) {
      return workspaceCollectionEntry;
    }
  }

  return snapshotLookups?.collectionsByPath?.[normalizedPathname] || null;
};

export const getCollectionEnvironmentPath = (collection, environment, defaultValue = null) => {
  if (!environment) {
    return defaultValue;
  }

  if (typeof environment.pathname === 'string' && environment.pathname.length > 0) {
    return normalizePath(environment.pathname);
  }

  if (!environment.name || !collection?.pathname) {
    return environment.name || defaultValue;
  }

  const extension = collection.format === 'yml' ? 'yml' : 'bru';
  return normalizePath(path.join(collection.pathname, 'environments', `${environment.name}.${extension}`));
};

export const findCollectionEnvironmentFromSnapshot = (collection, snapshotData = {}) => {
  const { environmentPath, selectedEnvironment } = snapshotData;

  const normalizedEnvironmentPath = normalizeSnapshotPathRef(environmentPath);

  if ((!normalizedEnvironmentPath && !selectedEnvironment) || !Array.isArray(collection?.environments)) {
    return null;
  }

  return collection.environments.find((environment) => {
    const environmentPathRef = normalizeSnapshotPathRef(environment?.pathname);

    if (normalizedEnvironmentPath && environmentPathRef === normalizedEnvironmentPath) {
      return true;
    }

    if (normalizedEnvironmentPath && environment?.uid === normalizedEnvironmentPath) {
      return true;
    }

    if (normalizedEnvironmentPath && environment?.name === normalizedEnvironmentPath) {
      return true;
    }

    return selectedEnvironment && environment?.name === selectedEnvironment;
  }) || null;
};

const getAccessor = (tab) => {
  if (tab.type === 'response-example') return 'pathname::exampleIndex';
  if (tab.type === 'mock-server' && tab.mockServerUid) return 'type::mockServerUid';
  if (tab.type === 'mock-response' && tab.uid) return 'type::mockResponseUid';
  if (SINGLETON_TAB_TYPES.has(tab.type)) return 'type';
  return 'pathname';
};

const getDefaultRequestPaneTabForType = (type) => {
  if (type === 'folder-settings') {
    return 'headers';
  }

  if (type === 'grpc-request' || type === 'ws-request') {
    return 'body';
  }

  if (type === 'graphql-request') {
    return 'query';
  }

  return 'params';
};

export const serializeTab = (tab, collection) => {
  const accessor = getAccessor(tab);
  const serialized = {
    type: tab.type,
    accessor,
    permanent: !tab.preview
  };

  if (accessor === 'pathname') {
    const item = findItemInCollection(collection, tab.uid);
    serialized.pathname = item?.pathname || tab.pathname;
    if (item?.name || tab.name) {
      serialized.name = item?.name || tab.name;
    }
  } else if (accessor === 'pathname::exampleName') {
    const item = findItemInCollection(collection, tab.itemUid);
    serialized.pathname = item?.pathname || tab.pathname;
    serialized.exampleName = tab.exampleName;
    const exampleIndex = item?.examples?.findIndex((example) => example.uid === tab.uid);
    if (typeof exampleIndex === 'number' && exampleIndex >= 0) {
      serialized.exampleIndex = exampleIndex;
    }
    serialized.exampleUid = tab.uid;
    if (tab.name) {
      serialized.name = tab.name;
    }
  } else if (accessor === 'pathname::exampleIndex') {
    const item = findItemInCollection(collection, tab.itemUid);
    serialized.pathname = item?.pathname || tab.pathname;
    const exampleIndex = item?.examples?.findIndex((example) => example.uid === tab.uid);
    if (typeof exampleIndex === 'number' && exampleIndex >= 0) {
      serialized.exampleIndex = exampleIndex;
    }
    serialized.exampleName = tab.exampleName;
    serialized.exampleUid = tab.uid;
    if (tab.name) {
      serialized.name = tab.name;
    }
  }

  const isRequest = isRequestTab(tab.type);
  if (isRequest && tab.requestPaneTab !== undefined) {
    serialized.request = {
      tab: tab.requestPaneTab,
      width: tab.requestPaneWidth,
      height: tab.requestPaneHeight
    };
  }

  if (isRequest && tab.responsePaneTab !== undefined) {
    serialized.response = {
      tab: tab.responsePaneTab,
      format: tab.responseFormat,
      viewTab: tab.responseViewTab
    };
  }

  if (tab.type === 'mock-server' && tab.mockServerUid) {
    serialized.mockServerUid = tab.mockServerUid;
    if (tab.tabName) {
      serialized.name = tab.tabName;
    }
  }

  if (tab.type === 'mock-response') {
    if (tab.mockServerUid) {
      serialized.mockServerUid = tab.mockServerUid;
    }
    serialized.responseUid = tab.uid;
    if (tab.responseName || tab.tabName) {
      serialized.name = tab.responseName || tab.tabName;
    }
  }

  const isEnvironmentTab = tab.type === 'environment-settings' || tab.type === 'global-environment-settings';
  if (isEnvironmentTab && tab.tabState?.environment?.tab) {
    serialized.environment = { tab: tab.tabState.environment.tab };
  }

  return serialized;
};

export const serializeActiveTab = (tab, collection) => {
  if (!tab) return null;

  const accessor = getAccessor(tab);

  if (accessor === 'pathname') {
    const item = findItemInCollection(collection, tab.uid);
    return { accessor, value: item?.pathname || tab.pathname };
  }

  if (accessor === 'pathname::exampleName') {
    const item = findItemInCollection(collection, tab.itemUid);
    const pathname = item?.pathname || tab.pathname;
    return { accessor, value: `${pathname}::${tab.exampleName}` };
  }

  if (accessor === 'pathname::exampleIndex') {
    const item = findItemInCollection(collection, tab.itemUid);
    const pathname = item?.pathname || tab.pathname;
    const exampleIndex = item?.examples?.findIndex((example) => example.uid === tab.uid);

    if (typeof exampleIndex === 'number' && exampleIndex >= 0) {
      return { accessor, value: `${pathname}::${exampleIndex}` };
    }

    if (tab.exampleName) {
      return { accessor: 'pathname::exampleName', value: `${pathname}::${tab.exampleName}` };
    }

    return { accessor, value: `${pathname}::-1` };
  }

  if (tab.type === 'mock-server' && tab.mockServerUid) {
    return { accessor: 'type::mockServerUid', value: tab.mockServerUid };
  }

  if (tab.type === 'mock-response' && tab.uid) {
    return { accessor: 'type::mockResponseUid', value: tab.uid };
  }

  return { accessor: 'type', value: tab.type };
};

export const isActiveTab = (tab, activeTab, collection) => {
  if (!activeTab) return false;

  const { accessor, value } = activeTab;

  if (accessor === 'type::mockServerUid') {
    return normalizeTabType(tab.type) === 'mock-server' && tab.mockServerUid === value;
  }

  if (accessor === 'type::mockResponseUid') {
    return tab.type === 'mock-response' && tab.uid === value;
  }

  if (accessor === 'type') {
    const normalizedValue = normalizeTabType(value);
    const normalizedType = normalizeTabType(tab.type);
    return normalizedType === normalizedValue;
  }

  if (accessor === 'pathname') {
    const item = findItemInCollection(collection, tab.uid);
    return tab.type !== 'response-example'
      && tab.type !== 'mock-response'
      && (item?.pathname === value || tab.pathname === value);
  }

  if (accessor === 'pathname::exampleName') {
    const item = findItemInCollection(collection, tab.itemUid);
    const pathname = item?.pathname || tab.pathname;
    return `${pathname}::${tab.exampleName}` === value;
  }

  if (accessor === 'pathname::exampleIndex') {
    const item = findItemInCollection(collection, tab.itemUid);
    const pathname = item?.pathname || tab.pathname;
    const exampleIndex = item?.examples?.findIndex((example) => example.uid === tab.uid);

    return `${pathname}::${exampleIndex}` === value;
  }

  return false;
};

const resolveResponseExampleTabState = ({ item, pathname, exampleName, exampleIndex, exampleUid }) => {
  const hasExamples = Array.isArray(item?.examples);
  const hasProvidedExampleIndex = typeof exampleIndex === 'number' && exampleIndex >= 0;
  const hasValidExampleIndex = hasExamples && hasProvidedExampleIndex && exampleIndex < item.examples.length;

  let resolvedExample = null;
  if (hasExamples) {
    if (hasValidExampleIndex) {
      resolvedExample = item.examples[exampleIndex] || null;
    } else {
      if (typeof exampleUid === 'string' && exampleUid.length > 0) {
        resolvedExample = item.examples.find((ex) => ex.uid === exampleUid) || null;
      }

      if (!resolvedExample && exampleName) {
        resolvedExample = item.examples.find((ex) => ex.name === exampleName) || null;
      }
    }
  }

  const resolvedExampleIndex = hasExamples && resolvedExample?.uid
    ? item.examples.findIndex((ex) => ex.uid === resolvedExample.uid)
    : -1;

  const fallbackExampleIdentity = hasProvidedExampleIndex
    ? `${pathname}::${exampleIndex}`
    : `${pathname}::${exampleName}`;

  let normalizedExampleIndex = null;
  if (resolvedExampleIndex >= 0) {
    normalizedExampleIndex = resolvedExampleIndex;
  } else if (hasProvidedExampleIndex) {
    normalizedExampleIndex = exampleIndex;
  }

  return {
    uid: resolvedExample?.uid || fallbackExampleIdentity,
    itemUid: item?.uid || pathname,
    exampleName: resolvedExample?.name || exampleName,
    exampleIndex: normalizedExampleIndex
  };
};

export const deserializeTab = (snapshotTab, collection) => {
  const { accessor, pathname, exampleName, exampleIndex, exampleUid } = snapshotTab;
  const type = normalizeTabType(snapshotTab.type);
  const restoredRequestPaneTab = typeof snapshotTab.request?.tab === 'string' ? snapshotTab.request.tab : null;

  if (type === 'mock-server') {
    const mockServerUid = snapshotTab.mockServerUid || null;
    return {
      collectionUid: collection.uid,
      type: 'mock-server',
      mockServerUid,
      tabName: snapshotTab.name || snapshotTab.tabName || null,
      uid: mockServerUid || uuid(),
      preview: !snapshotTab.permanent,
      pathname: null,
      requestPaneTab: 'params',
      requestPaneWidth: null,
      requestPaneHeight: null,
      responsePaneTab: 'response',
      responseFormat: null,
      responseViewTab: null,
      responsePaneScrollPosition: null,
      scriptPaneTab: null
    };
  }

  if (type === 'mock-response') {
    const responseUid = snapshotTab.responseUid || snapshotTab.exampleUid || uuid();
    return {
      collectionUid: collection.uid,
      type: 'mock-response',
      mockServerUid: snapshotTab.mockServerUid || null,
      responseName: snapshotTab.name || snapshotTab.responseName || snapshotTab.tabName || null,
      tabName: snapshotTab.name || snapshotTab.tabName || null,
      uid: responseUid,
      preview: !snapshotTab.permanent,
      pathname: null,
      requestPaneTab: 'params',
      requestPaneWidth: null,
      requestPaneHeight: null,
      responsePaneTab: 'response',
      responseFormat: null,
      responseViewTab: null,
      responsePaneScrollPosition: null,
      scriptPaneTab: null
    };
  }

  const tab = {
    collectionUid: collection.uid,
    type,
    preview: !snapshotTab.permanent,
    name: snapshotTab.name || null,
    pathname: pathname || null,
    requestPaneTab: restoredRequestPaneTab || getDefaultRequestPaneTabForType(type),
    requestPaneWidth: snapshotTab.request?.width || null,
    requestPaneHeight: snapshotTab.request?.height || null,
    responsePaneTab: snapshotTab.response?.tab || 'response',
    responseFormat: snapshotTab.response?.format || null,
    responseViewTab: snapshotTab.response?.viewTab || null,
    responsePaneScrollPosition: null,
    scriptPaneTab: null
  };

  const isCollectionScopedSingleton = type === 'preferences'
    || type === 'environment-settings'
    || type === 'global-environment-settings';

  const needsTypeBasedFallback = accessor === 'type' || (accessor === 'pathname' && !pathname && isCollectionScopedSingleton);

  if (accessor === 'pathname' && pathname) {
    const item = findItemInCollectionByPathname(collection, pathname);
    const resolvedType = (item && isRequestTab(item.type)) ? item.type : type;
    tab.type = resolvedType;
    if (!restoredRequestPaneTab) {
      tab.requestPaneTab = getDefaultRequestPaneTabForType(resolvedType);
    }
    tab.uid = item?.uid || pathname;
    if (type === 'folder-settings') {
      tab.folderUid = item?.uid || pathname;
    }
  } else if ((accessor === 'pathname::exampleName' || accessor === 'pathname::exampleIndex') && pathname) {
    const item = findItemInCollectionByPathname(collection, pathname);
    const resolvedTabState = resolveResponseExampleTabState({ item, pathname, exampleName, exampleIndex, exampleUid });
    tab.uid = resolvedTabState.uid;
    tab.itemUid = resolvedTabState.itemUid;
    tab.exampleName = resolvedTabState.exampleName;
    tab.exampleIndex = resolvedTabState.exampleIndex;
  } else if (needsTypeBasedFallback) {
    const collectionUidFromSnapshot = typeof snapshotTab.collection === 'string' && snapshotTab.collection.length > 0
      ? snapshotTab.collection
      : (typeof snapshotTab.collectionUid === 'string' && snapshotTab.collectionUid.length > 0
          ? snapshotTab.collectionUid
          : null);

    if (type === 'collection-settings') {
      tab.uid = collectionUidFromSnapshot || collection.uid;
    } else if (type === 'preferences') {
      tab.uid = `${collection.uid}-preferences`;
    } else if (type === 'environment-settings') {
      tab.uid = `${collection.uid}-environment-settings`;
    } else if (type === 'global-environment-settings') {
      tab.uid = `${collection.uid}-global-environment-settings`;
    } else if (NON_REPLACEABLE_SINGLETON_TAB_TYPES.has(type)) {
      tab.uid = uuid();
    } else {
      tab.uid = type;
    }
  }

  if (!tab.uid && NON_REPLACEABLE_SINGLETON_TAB_TYPES.has(type)) {
    tab.uid = uuid();
  }
  if (snapshotTab.environment?.tab) {
    tab.tabState = { environment: { tab: snapshotTab.environment.tab } };
  }

  return tab;
};

const inFlightCollectionTabHydrations = new Map();

export const hasInFlightCollectionTabHydration = (collectionUid) => {
  return Boolean(collectionUid && inFlightCollectionTabHydrations.has(collectionUid));
};

export const waitForCollectionTabHydration = async (collectionUid) => {
  if (!collectionUid) {
    return;
  }

  while (inFlightCollectionTabHydrations.has(collectionUid)) {
    await inFlightCollectionTabHydrations.get(collectionUid).catch(() => {});
  }
};

const runHydrateCollectionTabs = async (
  collection,
  dispatch,
  restoreTabs,
  snapshotLookups = null,
  workspacePathname = null,
  strictWorkspaceScope = false
) => {
  const { ipcRenderer } = window;

  const tabsSnapshot = sanitizeSnapshotTabs(
    getTabsSnapshotFromLookups(
      collection.pathname,
      snapshotLookups,
      workspacePathname,
      strictWorkspaceScope
    )
    || await ipcRenderer.invoke('renderer:snapshot:get-tabs', collection.pathname, workspacePathname).catch(() => null)
  );

  const hasPersistedTabs = Array.isArray(tabsSnapshot?.tabs) && tabsSnapshot.tabs.length > 0;
  const hasPersistedActiveTab = Boolean(tabsSnapshot?.activeTab);
  const shouldRestoreEmptyWorkspaceScopedTabs = Boolean(workspacePathname) && (
    strictWorkspaceScope
    || Boolean(snapshotLookups?.hasWorkspaceScopedTabs)
    || isCollectionSharedAcrossWorkspaces(snapshotLookups, collection.pathname)
  );

  if (
    tabsSnapshot
    && Array.isArray(tabsSnapshot.tabs)
    && (hasPersistedTabs || hasPersistedActiveTab || shouldRestoreEmptyWorkspaceScopedTabs)
  ) {
    dispatch(restoreTabs({
      collection,
      tabs: tabsSnapshot.tabs,
      activeTab: tabsSnapshot.activeTab
    }));
  }
};

export const hydrateCollectionTabs = async (
  collection,
  dispatch,
  restoreTabs,
  snapshotLookups = null,
  workspacePathname = null,
  strictWorkspaceScope = false
) => {
  const collectionUid = collection?.uid;
  const previousHydration = collectionUid ? inFlightCollectionTabHydrations.get(collectionUid) : null;

  const hydrationPromise = (async () => {
    if (previousHydration) {
      await previousHydration.catch(() => {});
    }

    return runHydrateCollectionTabs(
      collection,
      dispatch,
      restoreTabs,
      snapshotLookups,
      workspacePathname,
      strictWorkspaceScope
    );
  })();

  if (collectionUid) {
    inFlightCollectionTabHydrations.set(collectionUid, hydrationPromise);
  }

  try {
    return await hydrationPromise;
  } finally {
    if (collectionUid && inFlightCollectionTabHydrations.get(collectionUid) === hydrationPromise) {
      inFlightCollectionTabHydrations.delete(collectionUid);
    }
  }
};

export const hydrateTabs = async (collections, dispatch, restoreTabs, snapshotLookups = null, workspacePathname = null) => {
  await Promise.all(
    collections.map((collection) => hydrateCollectionTabs(collection, dispatch, restoreTabs, snapshotLookups, workspacePathname))
  );
};

export const getActiveTabFromSnapshot = async (collectionPathname, collection, snapshotLookups = null, workspacePathname = null) => {
  const { ipcRenderer } = window;

  const tabsSnapshot = sanitizeSnapshotTabs(
    getTabsSnapshotFromLookups(collectionPathname, snapshotLookups, workspacePathname)
    || await ipcRenderer.invoke('renderer:snapshot:get-tabs', collectionPathname, workspacePathname).catch(() => null)
  );

  if (!tabsSnapshot?.activeTab || !tabsSnapshot?.tabs?.length) return null;

  const { accessor, value } = tabsSnapshot.activeTab;
  let snapshotTab = null;

  if (accessor === 'type::mockServerUid') {
    snapshotTab = tabsSnapshot.tabs.find((t) => (
      normalizeTabType(t.type) === 'mock-server' && t.mockServerUid === value
    ));
  } else if (accessor === 'type::mockResponseUid') {
    snapshotTab = tabsSnapshot.tabs.find((t) => (
      t.type === 'mock-response' && (t.responseUid === value || t.exampleUid === value)
    ));
  } else if (accessor === 'type') {
    const normalizedValue = normalizeTabType(value);
    snapshotTab = tabsSnapshot.tabs.find((t) => normalizeTabType(t.type) === normalizedValue);
  } else if (accessor === 'pathname') {
    snapshotTab = tabsSnapshot.tabs.find((t) => (
      t.pathname === value && t.type !== 'response-example' && t.type !== 'mock-response'
    ));
  } else if (accessor === 'pathname::exampleName') {
    snapshotTab = tabsSnapshot.tabs.find((t) => `${t.pathname}::${t.exampleName}` === value);
  } else if (accessor === 'pathname::exampleIndex') {
    snapshotTab = tabsSnapshot.tabs.find((t) => `${t.pathname}::${t.exampleIndex}` === value);

    if (!snapshotTab) {
      const [pathname, rawIndex] = value.split('::');
      const exampleIndex = Number(rawIndex);
      if (pathname && Number.isInteger(exampleIndex) && exampleIndex >= 0) {
        const candidateTabs = tabsSnapshot.tabs.filter((t) => t.type === 'response-example' && t.pathname === pathname);
        snapshotTab = candidateTabs[exampleIndex] || null;
      }
    }
  }

  if (!snapshotTab) return null;

  return deserializeTab(snapshotTab, collection);
};
