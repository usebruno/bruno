const Store = require('electron-store');
const fs = require('fs');
const path = require('path');
const yup = require('yup');

const SNAPSHOT_VERSION = '0.0.1';
const ENV_FILE_EXTENSIONS = ['bru', 'yml', 'yaml'];
const TAB_BAR_VIEWS = ['allTabs', 'byCollection'];

const isObject = (value) => value && typeof value === 'object' && !Array.isArray(value);
const isBarPosition = (value) => Number.isInteger(value) && value >= 0;
const isNonEmptyString = (value) => typeof value === 'string' && value.length > 0;

const normalizeLookupKey = (pathname) => {
  if (typeof pathname !== 'string' || !pathname) {
    return null;
  }

  return path.normalize(pathname);
};

const buildWorkspaceCollectionLookupKey = (workspacePathname, collectionPathname) => {
  const normalizedCollectionPath = normalizeLookupKey(collectionPathname);
  if (!normalizedCollectionPath) {
    return null;
  }

  const normalizedWorkspacePath = normalizeLookupKey(workspacePathname || '');
  return `${normalizedWorkspacePath || ''}::${normalizedCollectionPath}`;
};

const tabSchema = yup.object({
  type: yup.string().required(),
  accessor: yup.string().oneOf([
    'pathname',
    'pathname::exampleName',
    'pathname::exampleIndex',
    'type',
    'type::mockServerUid',
    'type::mockResponseUid'
  ]).required(),
  pathname: yup.string().nullable(),
  permanent: yup.boolean().required(),
  name: yup.string().optional(),
  exampleName: yup.string().optional(),
  exampleIndex: yup.number().integer().min(0).optional(),
  exampleUid: yup.string().optional(),
  mockServerUid: yup.string().nullable().optional(),
  responseUid: yup.string().optional(),
  tabName: yup.string().optional(),
  request: yup.object({
    tab: yup.string(),
    width: yup.number().nullable(),
    height: yup.number().nullable()
  }).optional(),
  response: yup.object({
    tab: yup.string(),
    format: yup.string().nullable(),
    viewTab: yup.string().nullable()
  }).optional(),
  environment: yup.object({
    tab: yup.string()
  }).optional(),
  barPosition: yup.number().integer().min(0).optional(),
  savedRequestMethod: yup.string().optional()
});

const activeTabSchema = yup.object({
  accessor: yup.string().oneOf([
    'pathname',
    'pathname::exampleName',
    'pathname::exampleIndex',
    'type',
    'type::mockServerUid',
    'type::mockResponseUid'
  ]).required(),
  value: yup.string().required()
});

const collectionSchema = yup.object({
  pathname: yup.string().required(),
  workspacePathname: yup.string().optional().default(''),
  environment: yup.object({
    collection: yup.string(),
    global: yup.string()
  }).required(),
  environmentPath: yup.string().optional(),
  selectedEnvironment: yup.string().optional(),
  isOpen: yup.boolean().required(),
  isMounted: yup.boolean().required(),
  tabsSaveNumber: yup.number().integer().min(0).optional(),
  activeTab: activeTabSchema.nullable(),
  tabs: yup.array().of(tabSchema).required()
});

const workspaceSchema = yup.object({
  pathname: yup.string().required(),
  environment: yup.string().defined(),
  lastActiveCollectionPathname: yup.string().nullable(),
  activeWorkspaceTabType: yup.string().nullable(),
  sorting: yup.mixed().oneOf(['alphabetical', 'reverseAlphabetical', 'default']),
  apiSpecTabs: yup.array().of(yup.string()).optional(),
  activeApiSpecTabPathname: yup.string().nullable(),
  workspaceTabs: yup.array().of(yup.string()).optional(),
  tabBar: yup.object().optional(),
  collections: yup.array().of(yup.string()).optional()
});

const devToolsSchema = yup.object({
  open: yup.boolean().required(),
  activeTab: yup.string().defined(),
  tabs: yup.object().shape({
    console: yup.object().shape({}).optional(),
    network: yup.object().shape({}).optional(),
    performance: yup.object().shape({}).optional(),
    terminal: yup.object().shape({}).optional()
  })
});

const sidebarSchema = yup.object({
  collapsed: yup.boolean().optional(),
  width: yup.number().optional()
});

const snapshotSchema = yup.object({
  version: yup.string().defined(),
  activeWorkspacePath: yup.string().nullable(),
  extras: yup.object({
    devTools: devToolsSchema.required(),
    sidebar: sidebarSchema.optional()
  }).required(),
  workspaces: yup.array().of(workspaceSchema).required(),
  collections: yup.array().of(collectionSchema).required()
});

const emptySnapshot = {
  version: SNAPSHOT_VERSION,
  activeWorkspacePath: null,
  extras: {
    devTools: {
      open: false
    }
  },
  workspaces: [],
  collections: []
};

class SnapshotManager {
  constructor() {
    this.store = new Store({
      name: 'ui-state-snapshot',
      clearInvalidConfig: true,
      defaults: emptySnapshot
    });
    this._lookupCache = null;
  }

  // --- Reads ---

  getSnapshot() {
    return this._normalizeSnapshot(this.store.store);
  }

  getCollection(pathname, workspacePathname = null) {
    const normalizedPath = normalizeLookupKey(pathname);
    if (!normalizedPath) {
      return null;
    }

    const { collectionsByPath, collectionsByWorkspaceAndPath } = this._buildLookupMaps();
    const workspaceCollectionKey = buildWorkspaceCollectionLookupKey(workspacePathname, pathname);
    const collection = (workspaceCollectionKey && collectionsByWorkspaceAndPath[workspaceCollectionKey])
      || collectionsByPath[normalizedPath];

    if (!collection) {
      return null;
    }

    return {
      pathname: collection.pathname,
      workspacePathname: collection.workspacePathname,
      environment: collection.environment,
      environmentPath: collection.environmentPath,
      selectedEnvironment: collection.selectedEnvironment,
      isOpen: collection.isOpen,
      isMounted: collection.isMounted
    };
  }

  getSidebar() {
    const snapshot = this._normalizeSnapshot(this.store.store);
    return snapshot?.extras?.sidebar || null;
  }

  // --- Writes ---

  saveSnapshot(data) {
    try {
      const normalizedSnapshot = this._normalizeSnapshot(data);
      try {
        snapshotSchema.validateSync(normalizedSnapshot, { strict: false });
      } catch (err) {
        this._dropInvalidTabs(normalizedSnapshot);
        snapshotSchema.validateSync(normalizedSnapshot, { strict: false });
      }
      this.store.store = normalizedSnapshot;
      this._lookupCache = null;
      return true;
    } catch (err) {
      console.error('Failed to save snapshot:', err.message);
      return false;
    }
  }

  _dropInvalidTabs(snapshot) {
    (snapshot.collections || []).forEach((collection) => {
      collection.tabs = (collection.tabs || []).filter((tab) => {
        if (tabSchema.isValidSync(tab)) {
          return true;
        }
        console.warn(`Dropping an invalid saved tab of type "${tab?.type}" from ${collection.pathname}`);
        return false;
      });
    });
  }

  resetSnapshot() {
    this.store.delete('activeWorkspacePath');
    this.store.set('workspaces', (this.store.store?.workspaces ?? []).map((d) => {
      d.lastActiveCollectionPathname = undefined;
      d.activeWorkspaceTabType = undefined;
      d.apiSpecTabs = undefined;
      d.activeApiSpecTabPathname = undefined;
      d.workspaceTabs = undefined;
      d.tabBar = undefined;
      return d;
    }));
    this.store.set('collections', (this.store.store?.collections ?? []).map((d) => {
      if ('tabs' in d) {
        d.tabs = [];
      }
      if ('activeTab' in d) {
        d.activeTab = undefined;
      }
      d.tabsSaveNumber = undefined;
      return d;
    }));
  }

  // Remaps .bru → .yml tab pathnames across every workspace entry for this collection.
  // Shared collections keep per-workspace tab lists; migrate must update all of them.
  remapCollectionTabPaths(collectionPathname, pathMap) {
    const normalizedCollectionPath = normalizeLookupKey(collectionPathname);
    if (!normalizedCollectionPath || !isObject(pathMap)) {
      return;
    }

    const normalizedPathMap = {};
    Object.entries(pathMap).forEach(([oldPath, newPath]) => {
      const normalizedOld = normalizeLookupKey(oldPath);
      if (normalizedOld && typeof newPath === 'string' && newPath) {
        normalizedPathMap[normalizedOld] = newPath;
      }
    });

    if (Object.keys(normalizedPathMap).length === 0) {
      return;
    }

    const remapPathname = (pathname) => {
      if (typeof pathname !== 'string') {
        return pathname;
      }
      const normalized = normalizeLookupKey(pathname);
      return normalizedPathMap[normalized] || pathname;
    };

    const remapActiveTab = (activeTab) => {
      if (!isObject(activeTab) || typeof activeTab.value !== 'string') {
        return activeTab;
      }
      if (activeTab.accessor === 'pathname') {
        return { accessor: activeTab.accessor, value: remapPathname(activeTab.value) };
      }
      if (activeTab.accessor === 'pathname::exampleName' || activeTab.accessor === 'pathname::exampleIndex') {
        const separatorIndex = activeTab.value.indexOf('::');
        if (separatorIndex === -1) {
          return activeTab;
        }
        const pathnamePart = activeTab.value.slice(0, separatorIndex);
        const suffix = activeTab.value.slice(separatorIndex);
        return { accessor: activeTab.accessor, value: `${remapPathname(pathnamePart)}${suffix}` };
      }
      return activeTab;
    };

    const snapshot = this._normalizeSnapshot(this.store.store);
    let changed = false;

    snapshot.collections.forEach((collection) => {
      if (normalizeLookupKey(collection.pathname) !== normalizedCollectionPath) {
        return;
      }

      if (Array.isArray(collection.tabs)) {
        collection.tabs.forEach((tab) => {
          if (tab && typeof tab.pathname === 'string') {
            const remapped = remapPathname(tab.pathname);
            if (remapped !== tab.pathname) {
              tab.pathname = remapped;
              changed = true;
            }
          }
        });
      }

      const remappedActiveTab = remapActiveTab(collection.activeTab);
      if (remappedActiveTab !== collection.activeTab) {
        collection.activeTab = remappedActiveTab;
        changed = true;
      }
    });

    if (changed) {
      this.store.store = snapshot;
      this._lookupCache = null;
    }
  }

  setCollection(pathname, data) {
    const normalizedPath = normalizeLookupKey(pathname);
    if (!normalizedPath) {
      return;
    }

    const requestedWorkspacePathname = typeof data?.workspacePathname === 'string'
      ? data.workspacePathname
      : null;
    const normalizedRequestedWorkspacePath = normalizeLookupKey(requestedWorkspacePathname || '');

    const snapshot = this._normalizeSnapshot(this.store.store);
    const existingCollection = snapshot.collections.find((collection) => {
      if (normalizeLookupKey(collection.pathname) !== normalizedPath) {
        return false;
      }

      if (requestedWorkspacePathname === null) {
        return true;
      }

      return normalizeLookupKey(collection.workspacePathname || '') === normalizedRequestedWorkspacePath;
    });

    const mergedCollection = {
      ...(existingCollection || {}),
      ...(isObject(data) ? data : {}),
      environment: {
        ...(isObject(existingCollection?.environment) ? existingCollection.environment : {}),
        ...(isObject(data?.environment) ? data.environment : {})
      },
      activeTab: isObject(data) && 'activeTab' in data ? data.activeTab : existingCollection?.activeTab,
      tabs: isObject(data) && 'tabs' in data ? data.tabs : existingCollection?.tabs,
      environmentPath: data?.environmentPath ?? existingCollection?.environmentPath,
      selectedEnvironment: data?.selectedEnvironment ?? existingCollection?.selectedEnvironment
    };

    const normalizedCollection = this._normalizeCollectionEntry(pathname, mergedCollection);
    const collectionIndex = snapshot.collections.findIndex((collection) => {
      if (normalizeLookupKey(collection.pathname) !== normalizedPath) {
        return false;
      }

      if (requestedWorkspacePathname === null) {
        return true;
      }

      return normalizeLookupKey(collection.workspacePathname || '') === normalizedRequestedWorkspacePath;
    });

    if (collectionIndex === -1) {
      snapshot.collections.push(normalizedCollection);
    } else {
      snapshot.collections[collectionIndex] = normalizedCollection;
    }

    this.store.store = snapshot;
    this._lookupCache = null;
  }

  async update({ type, data }) {
    switch (type) {
      case 'COLLECTION_ENVIRONMENT':
        await this.updateCollectionEnvironment(data || {});
        break;
      default:
        break;
    }
  }

  async updateCollectionEnvironment({ collectionPath, environmentPath, selectedEnvironment, workspacePathname = null }) {
    if (!collectionPath) {
      return;
    }

    const activeWorkspacePath = typeof this.store.store?.activeWorkspacePath === 'string'
      ? this.store.store.activeWorkspacePath
      : null;
    const resolvedWorkspacePathname = typeof workspacePathname === 'string' && workspacePathname.length > 0
      ? workspacePathname
      : activeWorkspacePath;

    const existingCollection = this.getCollection(collectionPath, resolvedWorkspacePathname) || {};
    const existingEnvironment = isObject(existingCollection.environment) ? existingCollection.environment : {};
    const incomingEnvironmentRef = environmentPath === undefined ? selectedEnvironment : environmentPath;
    const normalizedEnvironmentPath = await this._normalizeCollectionEnvironmentRefAsync(collectionPath, incomingEnvironmentRef);

    this.setCollection(collectionPath, {
      workspacePathname: typeof resolvedWorkspacePathname === 'string'
        ? resolvedWorkspacePathname
        : (typeof existingCollection.workspacePathname === 'string' ? existingCollection.workspacePathname : ''),
      environment: {
        collection: normalizedEnvironmentPath,
        global: typeof existingEnvironment.global === 'string' ? existingEnvironment.global : ''
      },
      environmentPath: normalizedEnvironmentPath,
      selectedEnvironment: typeof selectedEnvironment === 'string' ? selectedEnvironment : '',
      isOpen: typeof existingCollection.isOpen === 'boolean' ? existingCollection.isOpen : false,
      isMounted: typeof existingCollection.isMounted === 'boolean' ? existingCollection.isMounted : false
    });
  }

  _normalizeSnapshot(snapshot = {}) {
    const sidebar = this._normalizeSidebar(snapshot?.extras?.sidebar);
    const extras = {
      devTools: this._normalizeDevTools(snapshot?.extras?.devTools)
    };
    if (sidebar !== undefined) {
      extras.sidebar = sidebar;
    }
    return {
      version: snapshot.version ?? SNAPSHOT_VERSION,
      activeWorkspacePath: typeof snapshot.activeWorkspacePath === 'string' ? snapshot.activeWorkspacePath : null,
      extras,
      workspaces: this._normalizeWorkspaceList(snapshot.workspaces),
      collections: this._normalizeCollectionList(snapshot.collections, snapshot.tabs)
    };
  }

  _normalizeSidebar(sidebar) {
    if (!sidebar) {
      return undefined;
    }
    const result = {};
    if (typeof sidebar.collapsed === 'boolean') {
      result.collapsed = sidebar.collapsed;
    }
    if (typeof sidebar.width === 'number') {
      result.width = sidebar.width;
    }
    return Object.keys(result).length > 0 ? result : undefined;
  }

  _normalizeDevTools(devTools = {}) {
    const devToolKeys = [
      'console',
      'network',
      'performance',
      'terminal'
    ];
    const devToolTabs = isObject(devTools.tabs) ? devTools.tabs : {};

    const _snapshotEntry = {
      open: typeof devTools?.open === 'boolean' ? devTools.open : false,
      activeTab: typeof devTools.activeTab === 'string' ? devTools.activeTab : 'terminal',
      tabs: {}
    };

    devToolKeys.forEach((key) => {
      if (key in devToolTabs) {
        _snapshotEntry.tabs[key] = devToolTabs[key];
      }
    });

    return _snapshotEntry;
  }

  _normalizeWorkspaceList(workspaces) {
    const workspaceMap = new Map();

    if (Array.isArray(workspaces)) {
      workspaces.forEach((workspace) => {
        if (!isObject(workspace) || typeof workspace.pathname !== 'string') {
          return;
        }

        const normalizedWorkspace = this._normalizeWorkspaceEntry(workspace.pathname, workspace);
        const normalizedPath = normalizeLookupKey(workspace.pathname);

        if (normalizedPath) {
          workspaceMap.set(normalizedPath, normalizedWorkspace);
        }
      });
    } else if (isObject(workspaces)) {
      Object.entries(workspaces).forEach(([workspacePathname, workspace]) => {
        const normalizedWorkspace = this._normalizeWorkspaceEntry(workspacePathname, workspace);
        const normalizedPath = normalizeLookupKey(workspacePathname);

        if (normalizedPath) {
          workspaceMap.set(normalizedPath, normalizedWorkspace);
        }
      });
    }

    return [...workspaceMap.values()];
  }

  _normalizeWorkspaceEntry(pathname, workspace = {}) {
    const collections = this._normalizePathList(workspace.collections);
    const tabBar = this._normalizeTabBar(workspace.tabBar);

    return {
      pathname,
      environment: typeof workspace.environment === 'string' ? workspace.environment : '',
      lastActiveCollectionPathname: typeof workspace.lastActiveCollectionPathname === 'string'
        ? workspace.lastActiveCollectionPathname
        : null,
      activeWorkspaceTabType: isNonEmptyString(workspace.activeWorkspaceTabType)
        ? workspace.activeWorkspaceTabType
        : null,
      sorting: typeof workspace.sorting === 'string' ? workspace.sorting : 'default',
      apiSpecTabs: this._normalizePathList(workspace.apiSpecTabs),
      activeApiSpecTabPathname: typeof workspace.activeApiSpecTabPathname === 'string'
        ? workspace.activeApiSpecTabPathname
        : null,
      workspaceTabs: Array.isArray(workspace.workspaceTabs)
        ? [...new Set(workspace.workspaceTabs.filter(isNonEmptyString))]
        : [],
      ...(tabBar ? { tabBar } : {}),
      collections
    };
  }

  _normalizeTabBar(tabBar) {
    if (!isObject(tabBar)) {
      return null;
    }

    const { workspaceTabPositions, activeTabPosition, lastSaveNumber, tabBarView, workspaceTabState, ...unknownKeys } = tabBar;
    const normalized = { ...unknownKeys };

    if (isObject(workspaceTabPositions)) {
      normalized.workspaceTabPositions = Object.fromEntries(
        Object.entries(workspaceTabPositions).filter(([, position]) => isBarPosition(position))
      );
    }
    if (isBarPosition(activeTabPosition)) {
      normalized.activeTabPosition = activeTabPosition;
    }
    if (isBarPosition(lastSaveNumber)) {
      normalized.lastSaveNumber = lastSaveNumber;
    }
    if (TAB_BAR_VIEWS.includes(tabBarView)) {
      normalized.tabBarView = tabBarView;
    }
    if (isObject(workspaceTabState)) {
      normalized.workspaceTabState = Object.fromEntries(
        Object.entries(workspaceTabState).filter(([, state]) => isObject(state))
      );
    }

    return normalized;
  }

  _normalizeSavedTab(tab) {
    const { barPosition, savedRequestMethod, ...otherFields } = tab;
    return {
      ...otherFields,
      ...(isBarPosition(barPosition) ? { barPosition } : {}),
      ...(isNonEmptyString(savedRequestMethod) ? { savedRequestMethod } : {})
    };
  }

  _normalizePathList(paths) {
    if (!Array.isArray(paths)) {
      return [];
    }

    const dedupedPaths = new Map();

    paths.forEach((entry) => {
      const rawPath = typeof entry === 'string'
        ? entry
        : (isObject(entry) && typeof entry.path === 'string' ? entry.path : null);

      if (!rawPath) {
        return;
      }

      const normalizedPath = normalizeLookupKey(rawPath);
      if (!normalizedPath || dedupedPaths.has(normalizedPath)) {
        return;
      }

      dedupedPaths.set(normalizedPath, rawPath);
    });

    return [...dedupedPaths.values()];
  }

  _normalizeCollectionList(collections, tabs) {
    const collectionMap = new Map();

    if (Array.isArray(collections)) {
      const rawCollectionsByKey = new Map();

      collections.forEach((collection) => {
        if (!isObject(collection) || typeof collection.pathname !== 'string') {
          return;
        }

        const workspacePathname = typeof collection.workspacePathname === 'string' ? collection.workspacePathname : '';
        const normalizedPath = normalizeLookupKey(collection.pathname);
        const key = buildWorkspaceCollectionLookupKey(workspacePathname, collection.pathname) || normalizedPath;

        if (!key) {
          return;
        }

        const existingRaw = rawCollectionsByKey.get(key);
        const mergedRaw = existingRaw
          ? {
              ...existingRaw,
              ...collection,
              environment: {
                ...(isObject(existingRaw.environment) ? existingRaw.environment : {}),
                ...(isObject(collection.environment) ? collection.environment : {})
              }
            }
          : collection;

        rawCollectionsByKey.set(key, mergedRaw);
      });

      rawCollectionsByKey.forEach((mergedRaw, key) => {
        const normalizedCollection = this._normalizeCollectionEntry(mergedRaw.pathname, mergedRaw);
        collectionMap.set(key, normalizedCollection);
      });

      return [...collectionMap.values()];
    }

    const collectionEntries = collections ?? [];
    const tabsEntries = tabs ?? [];
    const collectionPathnames = new Set([...collectionEntries, ...tabsEntries]);

    collectionPathnames.forEach((collectionPathname) => {
      const normalizedCollection = this._normalizeCollectionEntry(
        collectionPathname,
        collectionEntries[collectionPathname],
        tabsEntries[collectionPathname]
      );
      const normalizedPath = normalizeLookupKey(collectionPathname);

      if (normalizedPath) {
        collectionMap.set(normalizedPath, normalizedCollection);
      }
    });

    return [...collectionMap.values()];
  }

  _normalizeCollectionEntry(pathname, collection = {}, tabsEntry = {}) {
    const environment = isObject(collection.environment) ? collection.environment : {};
    const tabsEntryObject = isObject(tabsEntry) ? tabsEntry : {};
    const collectionEnvironmentRef = environment.collection ?? collection.environmentPath ?? collection.selectedEnvironment;
    const normalizedEnvironmentPath = this._normalizeCollectionEnvironmentRef(pathname, collectionEnvironmentRef);

    const savedTabs = Array.isArray(tabsEntryObject.tabs)
      ? tabsEntryObject.tabs
      : (Array.isArray(collection.tabs) ? collection.tabs : []);
    const tabs = savedTabs.filter((tab) => isObject(tab)).map((tab) => this._normalizeSavedTab(tab));

    return {
      pathname,
      workspacePathname: typeof collection.workspacePathname === 'string' ? collection.workspacePathname : '',
      environment: {
        collection: normalizedEnvironmentPath,
        global: typeof environment.global === 'string' ? environment.global : ''
      },
      environmentPath: normalizedEnvironmentPath,
      selectedEnvironment: typeof collection.selectedEnvironment === 'string' ? collection.selectedEnvironment : '',
      isOpen: typeof collection.isOpen === 'boolean' ? collection.isOpen : false,
      isMounted: typeof collection.isMounted === 'boolean' ? collection.isMounted : false,
      ...(isBarPosition(collection.tabsSaveNumber) ? { tabsSaveNumber: collection.tabsSaveNumber } : {}),
      activeTab: this._normalizeActiveTab(tabsEntryObject.activeTab ?? collection.activeTab),
      tabs
    };
  }

  _normalizeCollectionEnvironmentRef(collectionPath, environmentRef) {
    if (typeof environmentRef !== 'string') {
      return '';
    }

    const trimmedRef = environmentRef.trim();
    if (!trimmedRef) {
      return '';
    }

    if (path.isAbsolute(trimmedRef)) {
      return path.normalize(trimmedRef);
    }

    return trimmedRef;
  }

  async _normalizeCollectionEnvironmentRefAsync(collectionPath, environmentRef) {
    if (typeof environmentRef !== 'string') {
      return '';
    }

    const trimmedRef = environmentRef.trim();
    if (!trimmedRef) {
      return '';
    }

    if (path.isAbsolute(trimmedRef)) {
      return path.normalize(trimmedRef);
    }

    const resolvedEnvironmentPath = await this._resolveEnvironmentPathByNameAsync(collectionPath, trimmedRef);
    if (resolvedEnvironmentPath) {
      return resolvedEnvironmentPath;
    }

    return trimmedRef;
  }

  async _resolveEnvironmentPathByNameAsync(collectionPath, environmentName) {
    if (typeof collectionPath !== 'string' || !collectionPath || typeof environmentName !== 'string' || !environmentName) {
      return null;
    }

    const environmentsDir = path.join(collectionPath, 'environments');
    try {
      await fs.promises.access(environmentsDir, fs.constants.F_OK);
    } catch {
      return null;
    }

    for (const extension of ENV_FILE_EXTENSIONS) {
      const environmentFilePath = path.join(environmentsDir, `${environmentName}.${extension}`);
      try {
        await fs.promises.access(environmentFilePath, fs.constants.F_OK);
        return path.normalize(environmentFilePath);
      } catch {
        // keep checking other supported extensions
      }
    }

    return null;
  }

  _normalizeActiveTab(activeTab) {
    if (!isObject(activeTab)) {
      return null;
    }

    if (![
      'pathname',
      'pathname::exampleName',
      'pathname::exampleIndex',
      'type',
      'type::mockServerUid',
      'type::mockResponseUid'
    ].includes(activeTab.accessor) || typeof activeTab.value !== 'string') {
      return null;
    }

    return {
      accessor: activeTab.accessor,
      value: activeTab.value
    };
  }

  _buildLookupMaps() {
    if (this._lookupCache) {
      return this._lookupCache;
    }

    const normalizedSnapshot = this._normalizeSnapshot(this.store.store);
    const workspacesByPath = {};
    const collectionsByPath = {};
    const collectionsByWorkspaceAndPath = {};
    const activeWorkspacePath = typeof normalizedSnapshot.activeWorkspacePath === 'string'
      ? normalizeLookupKey(normalizedSnapshot.activeWorkspacePath)
      : null;

    normalizedSnapshot.workspaces.forEach((workspace) => {
      const normalizedPath = normalizeLookupKey(workspace.pathname);
      if (!normalizedPath) {
        return;
      }

      workspacesByPath[normalizedPath] = workspace;
    });

    normalizedSnapshot.collections.forEach((collection) => {
      const normalizedPath = normalizeLookupKey(collection.pathname);
      if (!normalizedPath) {
        return;
      }

      const existing = collectionsByPath[normalizedPath];
      const incomingIsActive = Boolean(
        activeWorkspacePath && normalizeLookupKey(collection.workspacePathname || '') === activeWorkspacePath
      );
      const existingIsActive = Boolean(
        existing && activeWorkspacePath && normalizeLookupKey(existing.workspacePathname || '') === activeWorkspacePath
      );
      const shouldWritePath = !existing
        || (incomingIsActive && !existingIsActive)
        || (incomingIsActive && existingIsActive && Boolean(collection.selectedEnvironment || collection.environment?.collection))
        || (!incomingIsActive && !existingIsActive);

      if (shouldWritePath) {
        collectionsByPath[normalizedPath] = collection;
      }

      const workspaceCollectionKey = buildWorkspaceCollectionLookupKey(collection.workspacePathname, collection.pathname);
      if (workspaceCollectionKey) {
        collectionsByWorkspaceAndPath[workspaceCollectionKey] = collection;
      }
    });

    this._lookupCache = {
      workspacesByPath,
      collectionsByPath,
      collectionsByWorkspaceAndPath
    };

    return this._lookupCache;
  }
}

module.exports = new SnapshotManager();
