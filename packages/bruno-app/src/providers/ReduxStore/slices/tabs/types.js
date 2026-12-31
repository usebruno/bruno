export const TAB_SCOPE = {
  COLLECTION: 'collection',
  WORKSPACE: 'workspace'
};

export const OWNER_NAME_POSITION = {
  INSTEAD_OF_TITLE: 'insteadOfTitle',
  BEFORE_TITLE: 'beforeTitle',
  AFTER_TITLE: 'afterTitle'
};

export const PERSIST_ACCESSOR = {
  PATHNAME: 'pathname',
  TYPE: 'type',
  EXAMPLE: 'pathname::exampleIndex',
  WORKSPACE_TAB: 'workspaceTab',
  API_SPEC: 'apiSpec'
};

const requestTabType = {
  scope: TAB_SCOPE.COLLECTION,
  isRequest: true,
  singleton: false,
  previewByDefault: true,
  persist: { accessor: PERSIST_ACCESSOR.PATHNAME },
  label: null,
  closeSaved: true,
  hasContextMenu: true
};

const collectionSingleton = ({ text, icon, previewByDefault = false, restoreUid = null, persist = true, ownerNamePosition = null }) => ({
  scope: TAB_SCOPE.COLLECTION,
  isRequest: false,
  singleton: true,
  previewByDefault,
  persist: persist ? { accessor: PERSIST_ACCESSOR.TYPE, restoreUid } : null,
  label: { text, icon, usesTabName: false, ownerNamePosition },
  closeSaved: false,
  hasContextMenu: false
});

const workspaceTab = ({ text, icon, uidSuffix, ownerNamePosition = null, persist = true }) => ({
  scope: TAB_SCOPE.WORKSPACE,
  isRequest: false,
  singleton: true,
  previewByDefault: false,
  persist: persist ? { accessor: PERSIST_ACCESSOR.WORKSPACE_TAB, workspaceTabUidSuffix: uidSuffix } : null,
  label: { text, icon, usesTabName: false, ownerNamePosition },
  closeSaved: false,
  hasContextMenu: false
});

export const TAB_TYPES = {
  'request': requestTabType,
  'http-request': requestTabType,
  'graphql-request': requestTabType,
  'grpc-request': requestTabType,
  'ws-request': requestTabType,
  'app': { ...requestTabType, isRequest: false, hasContextMenu: true },
  'response-example': {
    scope: TAB_SCOPE.COLLECTION,
    isRequest: false,
    singleton: false,
    previewByDefault: true,
    persist: { accessor: PERSIST_ACCESSOR.EXAMPLE },
    label: null,
    closeSaved: false,
    hasContextMenu: false
  },
  'folder-settings': {
    scope: TAB_SCOPE.COLLECTION,
    isRequest: false,
    singleton: false,
    previewByDefault: true,
    persist: { accessor: PERSIST_ACCESSOR.PATHNAME },
    label: { text: 'Folder', icon: 'folder', usesTabName: true },
    closeSaved: true,
    hasContextMenu: false
  },
  'collection-settings': collectionSingleton({
    text: 'Collection',
    icon: 'collection',
    previewByDefault: true,
    restoreUid: (collection) => collection.uid,
    ownerNamePosition: OWNER_NAME_POSITION.INSTEAD_OF_TITLE
  }),
  'collection-overview': collectionSingleton({
    text: 'Overview',
    icon: 'collection',
    previewByDefault: true,
    restoreUid: (collection) => `${collection.uid}-collection-overview`,
    ownerNamePosition: OWNER_NAME_POSITION.BEFORE_TITLE
  }),
  'collection-runner': collectionSingleton({ text: 'Runner', icon: 'runner', ownerNamePosition: OWNER_NAME_POSITION.BEFORE_TITLE }),
  'environment-settings': collectionSingleton({
    text: 'Environments',
    icon: 'environments',
    restoreUid: (collection) => `${collection.uid}-environment-settings`,
    ownerNamePosition: OWNER_NAME_POSITION.AFTER_TITLE
  }),
  'global-environment-settings': {
    ...workspaceTab({ text: 'Global Environments', icon: 'globalEnvironments', uidSuffix: 'global-environment-settings' }),
    singletonGroup: 'globalEnvironments'
  },
  'preferences': workspaceTab({ text: 'Preferences', icon: 'settings', uidSuffix: 'preferences' }),
  'changelog': workspaceTab({ text: 'What\'s New', icon: 'changelog', uidSuffix: 'changelog', persist: false }),
  'openapi-sync': collectionSingleton({ text: 'OpenAPI', icon: 'openapi', ownerNamePosition: OWNER_NAME_POSITION.BEFORE_TITLE }),
  'openapi-spec': collectionSingleton({ text: 'API Spec', icon: 'apiSpec', ownerNamePosition: OWNER_NAME_POSITION.BEFORE_TITLE }),
  'workspaceOverview': workspaceTab({
    text: 'Overview',
    icon: 'workspaceOverview',
    uidSuffix: 'overview',
    ownerNamePosition: OWNER_NAME_POSITION.INSTEAD_OF_TITLE
  }),
  'workspaceEnvironments': {
    ...workspaceTab({ text: 'Environments', icon: 'globalEnvironments', uidSuffix: 'environments' }),
    singletonGroup: 'globalEnvironments'
  },
  'api-spec': {
    scope: TAB_SCOPE.WORKSPACE,
    isRequest: false,
    singleton: false,
    previewByDefault: false,
    persist: { accessor: PERSIST_ACCESSOR.API_SPEC },
    label: { text: 'API Spec', icon: 'apiSpec', usesTabName: true },
    closeSaved: false,
    hasContextMenu: false
  },
  'mock-server': {
    scope: TAB_SCOPE.WORKSPACE,
    isRequest: false,
    singleton: false,
    previewByDefault: false,
    persist: null,
    label: { text: 'Mock Server', icon: 'mockServer', usesTabName: true },
    closeSaved: false,
    hasContextMenu: false
  },
  'mock-response': {
    scope: TAB_SCOPE.WORKSPACE,
    isRequest: false,
    singleton: false,
    previewByDefault: true,
    persist: null,
    label: { text: 'Response', icon: 'mockServer', usesTabName: true, getTabName: (tab) => tab.responseName || tab.tabName },
    closeSaved: false,
    hasContextMenu: false
  }
};

export const LEGACY_TAB_TYPE_ALIASES = {
  'mocker': 'mock-server',
  'mock-server-dashboard': 'mock-server'
};

export const normalizeTabType = (type) => LEGACY_TAB_TYPE_ALIASES[type] || type;

const UNKNOWN_TAB_TYPE = Object.freeze({
  scope: TAB_SCOPE.COLLECTION,
  isRequest: false,
  singleton: false,
  previewByDefault: false,
  persist: null,
  label: null,
  closeSaved: false,
  hasContextMenu: false,
  isUnknown: true
});

export const getTabType = (type) => TAB_TYPES[normalizeTabType(type)] || UNKNOWN_TAB_TYPE;

export const isRequestTabType = (type) => getTabType(type).isRequest === true;

export const isWorkspaceTabType = (type) => getTabType(type).persist?.accessor === PERSIST_ACCESSOR.WORKSPACE_TAB;

export const getWorkspaceTabTypes = () => Object.keys(TAB_TYPES).filter(isWorkspaceTabType);
