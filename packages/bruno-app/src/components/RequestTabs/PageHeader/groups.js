export const HEADER_GROUP = {
  WORKSPACE: 'workspace',
  COLLECTION: 'collection',
  GLOBAL_ENVIRONMENTS: 'global-environments',
  API_SPEC: 'api-spec',
  MOCK_SERVER: 'mock-server'
};

const APP_WIDE_TAB_TYPES = new Set(['preferences', 'changelog']);

const GROUP_BY_TAB_TYPE = {
  'global-environment-settings': HEADER_GROUP.GLOBAL_ENVIRONMENTS,
  'workspaceEnvironments': HEADER_GROUP.GLOBAL_ENVIRONMENTS,
  'api-spec': HEADER_GROUP.API_SPEC,
  'mock-server': HEADER_GROUP.MOCK_SERVER,
  'mock-response': HEADER_GROUP.MOCK_SERVER
};

export const getHeaderGroup = (tab, isScratchCollection) => {
  if (APP_WIDE_TAB_TYPES.has(tab.type)) {
    return null;
  }
  return GROUP_BY_TAB_TYPE[tab.type] || (isScratchCollection ? HEADER_GROUP.WORKSPACE : HEADER_GROUP.COLLECTION);
};
