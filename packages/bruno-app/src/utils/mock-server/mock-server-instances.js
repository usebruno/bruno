import get from 'lodash/get';
import { MOCK_SERVER_DELAY_MAX_MS } from '@usebruno/common';
import { normalizePath } from 'utils/common/path';
import { normalizeMockTabType } from 'utils/mock-server/mock-tab-type';
import { addTab, closeTabs, updateTabMeta } from 'providers/ReduxStore/slices/tabs';
import {
  loadMockServerInstances,
  refreshMockRoutes,
  removeMockServerData,
  removeMockServerInstance,
  setMockResponses,
  stopMockServer,
  upsertMockServerInstance
} from 'providers/ReduxStore/slices/mock-server/index';
export const DEFAULT_MOCK_SERVER_PORT = 4000;
export const MOCK_SERVER_PORT_MIN = 1;
export const MOCK_SERVER_PORT_MAX = 65535;

export const MOCK_SERVER_DELAY_HINT = `Whole number of milliseconds, 0 to ${MOCK_SERVER_DELAY_MAX_MS}.`;

export const getMockServerDelayError = (delay) => {
  const value = String(delay ?? '').trim();

  if (!value.length) {
    return '';
  }

  if (Number(value) < 0) {
    return 'Delay cannot be negative';
  }

  if (!/^\d+$/.test(value)) {
    return 'Delay must be a whole number of milliseconds';
  }

  if (Number(value) > MOCK_SERVER_DELAY_MAX_MS) {
    return `Delay must be ${MOCK_SERVER_DELAY_MAX_MS} ms or less`;
  }

  return '';
};

export const getMockServerPortRangeError = (port) => {
  const trimmedPort = typeof port === 'string' ? port.trim() : port;

  if (trimmedPort === '' || trimmedPort === null || trimmedPort === undefined) {
    return 'Port is required';
  }

  const normalizedPort = Number(trimmedPort);

  if (!Number.isInteger(normalizedPort)) {
    return 'Port must be a whole number';
  }

  if (normalizedPort < MOCK_SERVER_PORT_MIN) {
    return 'Port must be at least 1';
  }

  if (normalizedPort > MOCK_SERVER_PORT_MAX) {
    return 'Port must be 65535 or less';
  }

  return null;
};

export const isMockServerTab = (tab) => {
  const type = normalizeMockTabType(tab?.type);
  return type === 'mock-server' || type === 'mock-response';
};

export const isMockServerRelatedTab = (tab, mockServerUid) => isMockServerTab(tab) && tab?.mockServerUid === mockServerUid;

export const suggestNextMockServerPort = (instances, { excludeUid } = {}) => {
  const usedPorts = new Set(
    instances
      .filter((instance) => instance.uid !== excludeUid)
      .map((instance) => Number(instance.port))
      .filter((port) => port >= 1 && port <= 65535)
  );

  let port = DEFAULT_MOCK_SERVER_PORT;
  while (usedPorts.has(port)) {
    port += 1;
    if (port > 65535) {
      return DEFAULT_MOCK_SERVER_PORT;
    }
  }

  return port;
};

const linkedInstancesCache = new WeakMap();

const linkInstancesToOpenCollections = (instances, collections) => {
  const cached = linkedInstancesCache.get(instances);
  if (cached?.collections === collections) {
    return cached.linked;
  }

  let changed = false;
  const linked = instances.map((instance) => {
    if (instance.sourceType !== 'collection' || !instance.collectionPathname) {
      return instance;
    }

    const collectionPath = normalizePath(instance.collectionPathname);
    const openCollection = collections.find((collection) => normalizePath(collection.pathname) === collectionPath);
    if (!openCollection || openCollection.uid === instance.collectionUid) {
      return instance;
    }

    changed = true;
    return { ...instance, collectionUid: openCollection.uid };
  });

  const result = changed ? linked : instances;
  linkedInstancesCache.set(instances, { collections, linked: result });
  return result;
};

const getLinkedWorkspaceInstances = (state) => {
  const collections = state.collections?.collections || [];
  return Object.values(state.mockServer?.instancesByWorkspace || {})
    .map((instances) => linkInstancesToOpenCollections(instances, collections));
};

export const getMockServerInstances = (state, workspaceUid) => {
  if (!workspaceUid) {
    return getLinkedWorkspaceInstances(state).flat();
  }

  const instances = get(state.mockServer?.instancesByWorkspace, workspaceUid);
  return instances ? linkInstancesToOpenCollections(instances, state.collections?.collections || []) : [];
};

export const findMockServerInstance = (state, mockServerUid) => {
  for (const instances of getLinkedWorkspaceInstances(state)) {
    const instance = instances.find((item) => item.uid === mockServerUid);
    if (instance) {
      return instance;
    }
  }

  return null;
};

export const resolveMockServerInstance = (state, { mockServerUid, collectionUid }) => {
  if (mockServerUid) {
    return findMockServerInstance(state, mockServerUid);
  }

  const instances = getMockServerInstances(state);
  return instances.find((instance) => (
    instance.sourceType === 'collection' && instance.collectionUid === collectionUid
  )) || null;
};

export const hydrateMockServerInstances = (workspacePath, workspaceUid) => async (dispatch) => {
  if (!workspacePath || !workspaceUid) {
    return [];
  }

  const result = await dispatch(loadMockServerInstances({
    workspacePath,
    workspaceUid
  })).unwrap();

  return result.instances || [];
};

// Watcher push for a single mock server file (created, edited, or git-pulled on disk).
export const mockServerFileEvent = (workspaceUid, { instance, responses }) => async (dispatch, getState) => {
  if (!instance?.uid) {
    return;
  }

  dispatch(upsertMockServerInstance({ workspaceUid, instance: { ...instance, workspaceUid } }));
  dispatch(setMockResponses({ mockServerUid: instance.uid, responses: responses || [] }));

  const state = getState();
  const status = state.mockServer?.servers?.[instance.uid]?.status;
  if (status !== 'running' && status !== 'starting') {
    return;
  }

  const workspacePath = state.workspaces.workspaces.find((workspace) => workspace.uid === workspaceUid)?.pathname || null;

  try {
    await dispatch(refreshMockRoutes({
      mockServerUid: instance.uid,
      workspacePath
    })).unwrap();
  } catch {
    // Running server may have stopped between the file event and refresh.
  }
};

export const mockServerFileDeletedEvent = (workspaceUid, mockServerUid) => async (dispatch, getState) => {
  // The file can be deleted while the server is running (e.g. git checkout);
  // stop it first so it doesn't keep serving deleted routes on a bound port.
  const status = getState().mockServer?.servers?.[mockServerUid]?.status;
  if (status === 'running' || status === 'starting') {
    try {
      await dispatch(stopMockServer({ mockServerUid })).unwrap();
    } catch {
      // Continue removing the stale file-backed configuration.
    }
  }

  const tabUids = (getState().tabs?.tabs || [])
    .filter((tab) => isMockServerRelatedTab(tab, mockServerUid))
    .map((tab) => tab.uid);

  if (tabUids.length) {
    dispatch(closeTabs({ tabUids }));
  }

  dispatch(removeMockServerInstance({ workspaceUid, mockServerUid }));
  dispatch(removeMockServerData({ mockServerUid }));
};

export const saveMockServerInstance = (instance) => async (dispatch, getState) => {
  const state = getState();
  const workspacePath = resolveMockServerWorkspacePath(
    instance,
    state.workspaces.workspaces,
    state.workspaces.workspaces.find((workspace) => workspace.uid === state.workspaces.activeWorkspaceUid) || null
  );

  if (!workspacePath) {
    throw new Error('Workspace path is required.');
  }

  const result = await window.ipcRenderer.invoke('renderer:mock-server-save-instance', {
    workspacePath,
    instance
  });

  if (!result?.success) {
    throw new Error(result?.error || 'Failed to save mock server');
  }

  const savedInstance = result.instance || instance;
  dispatch(upsertMockServerInstance({
    workspaceUid: instance.workspaceUid,
    instance: savedInstance
  }));

  return savedInstance;
};

export const deleteMockServerInstance = (mockServerUid) => async (dispatch, getState) => {
  const state = getState();
  const instance = findMockServerInstance(state, mockServerUid);
  const serverState = state.mockServer?.servers?.[mockServerUid];
  const isActive = serverState?.status === 'running' || serverState?.status === 'starting';

  if (isActive) {
    try {
      await dispatch(stopMockServer({ mockServerUid })).unwrap();
    } catch {
      // Continue deleting the configuration even if stop fails.
    }
  }

  const workspacePath = resolveMockServerWorkspacePath(
    instance,
    state.workspaces.workspaces,
    state.workspaces.workspaces.find((workspace) => workspace.uid === state.workspaces.activeWorkspaceUid) || null
  );

  if (workspacePath) {
    const result = await window.ipcRenderer.invoke('renderer:mock-server-delete', {
      mockServerUid,
      workspacePath
    });

    if (!result?.success) {
      throw new Error(result?.error || 'Failed to delete mock server data');
    }
  }

  const tabUids = (state.tabs?.tabs || [])
    .filter((tab) => isMockServerRelatedTab(tab, mockServerUid))
    .map((tab) => tab.uid);

  if (tabUids.length) {
    dispatch(closeTabs({ tabUids }));
  }

  if (instance?.workspaceUid) {
    dispatch(removeMockServerInstance({
      workspaceUid: instance.workspaceUid,
      mockServerUid
    }));
  }

  dispatch(removeMockServerData({ mockServerUid }));

  return { mockServerUid };
};

export const createMockServerInstance = ({
  name,
  sourceType,
  collectionUid,
  collectionPathname,
  specPath,
  port,
  globalDelay,
  workspaceUid
}) => ({
  name: name.trim(),
  sourceType: sourceType || 'manual',
  collectionUid: sourceType === 'collection' ? collectionUid : null,
  collectionPathname: sourceType === 'collection' ? collectionPathname || null : null,
  specPath: sourceType === 'spec' ? specPath || null : null,
  port: Number(port) || DEFAULT_MOCK_SERVER_PORT,
  globalDelay: Number(globalDelay) || 0,
  workspaceUid
});

export const resolveInstanceSpec = (instance, apiSpecs) => {
  if (!instance || instance.sourceType !== 'spec' || !instance.specPath) {
    return null;
  }

  const byPath = apiSpecs.find(
    (spec) => normalizePath(spec.pathname) === normalizePath(instance.specPath)
  );
  if (byPath) {
    return byPath;
  }

  const filename = instance.specPath.split(/[\\/]/).pop();
  return {
    pathname: instance.specPath,
    name: filename,
    filename
  };
};

export const resolveMockServerWorkspacePath = (instance, workspaces = [], activeWorkspace = null) => {
  if (instance?.workspaceUid) {
    const workspace = workspaces.find((item) => item.uid === instance.workspaceUid);
    if (workspace?.pathname) {
      return workspace.pathname;
    }
  }

  return activeWorkspace?.pathname || null;
};

export const resolveMockServerStartPayload = (instance, { collection, apiSpecs, workspacePath }) => {
  const delayError = getMockServerDelayError(instance.globalDelay);
  if (delayError) {
    throw new Error(delayError);
  }

  const mockServerUid = instance.uid;
  const resolvedWorkspacePath = workspacePath || null;

  if (instance.sourceType === 'manual') {
    return {
      mockServerUid,
      serverName: instance.name,
      sourceType: 'manual',
      workspacePath: resolvedWorkspacePath,
      port: Number(instance.port),
      globalDelay: Number(instance.globalDelay) || 0
    };
  }

  if (instance.sourceType === 'spec') {
    const spec = resolveInstanceSpec(instance, apiSpecs);
    if (!spec?.pathname) {
      throw new Error('Selected API spec is not available. Open it in the workspace first.');
    }

    return {
      mockServerUid,
      serverName: instance.name,
      sourceType: 'spec',
      specPath: spec.pathname,
      workspacePath: resolvedWorkspacePath,
      port: Number(instance.port),
      globalDelay: Number(instance.globalDelay) || 0
    };
  }

  if (!collection?.pathname) {
    throw new Error('Selected collection is not available.');
  }

  return {
    mockServerUid,
    serverName: instance.name,
    sourceType: 'collection',
    collectionPath: collection.pathname,
    collectionName: collection.name,
    brunoConfig: collection.brunoConfig,
    workspacePath: resolvedWorkspacePath,
    port: Number(instance.port),
    globalDelay: Number(instance.globalDelay) || 0
  };
};

// Inline require: workspaces/actions imports this module.
const activeScratchCollectionUid = async (dispatch, getState) => {
  const { workspaces, activeWorkspaceUid } = getState().workspaces;
  const workspace = workspaces.find((item) => item.uid === activeWorkspaceUid);
  if (!workspace) {
    return null;
  }

  if (workspace.scratchCollectionUid) {
    return workspace.scratchCollectionUid;
  }

  const { mountScratchCollection } = require('providers/ReduxStore/slices/workspaces/actions');
  return (await dispatch(mountScratchCollection(workspace.uid)))?.uid || null;
};

export const openMockServerDashboard = (instance) => async (dispatch, getState) => {
  const collectionUid = await activeScratchCollectionUid(dispatch, getState);
  if (!collectionUid) {
    return;
  }

  dispatch(addTab({
    uid: instance.uid,
    collectionUid,
    mockServerUid: instance.uid,
    tabName: instance.name,
    type: 'mock-server'
  }));
};

export const openMockResponseTab = (instance, response) => async (dispatch, getState) => {
  const collectionUid = await activeScratchCollectionUid(dispatch, getState);
  if (!collectionUid) {
    return;
  }

  dispatch(addTab({
    uid: response.uid,
    type: 'mock-response',
    mockServerUid: instance.uid,
    collectionUid,
    responseName: response.name,
    tabName: response.name,
    preview: false
  }));
};

export const updateMockServerTabName = (instance) => (dispatch) => {
  dispatch(updateTabMeta({
    uid: instance.uid,
    tabName: instance.name
  }));
};

export const isMockServerNameTaken = (instances, name, excludeUid = null) => {
  const normalized = name?.trim().toLowerCase();
  if (!normalized) {
    return false;
  }

  return instances.some((instance) => (
    instance.uid !== excludeUid && instance.name.trim().toLowerCase() === normalized
  ));
};

export const getAvailableMockServerCloneName = (instances, name) => {
  const baseName = `${name} copy`;
  let candidate = baseName;
  for (let suffix = 2; isMockServerNameTaken(instances, candidate); suffix += 1) {
    candidate = `${baseName} ${suffix}`;
  }

  return candidate;
};

// Mock server names follow collection-name rules: any characters are allowed.
// The on-disk filename is sanitized separately by the main process and can
// differ from the name stored in the file's info block.
export const getMockServerNameError = (name) => {
  const value = name == null ? '' : String(name).trim();

  if (!value.length) {
    return 'Name is required';
  }

  if (value.length > 255) {
    return 'Must be 255 characters or less';
  }

  return '';
};

export const blockMockServerDelayKeys = (event) => {
  if (['e', 'E', '+', '-', '.', ','].includes(event.key)) {
    event.preventDefault();
  }
};

export const isMockServerPortTaken = (instances, port, excludeUid = null) => {
  const normalizedPort = Number(port);
  if (!normalizedPort) {
    return false;
  }

  return instances.some((instance) => (
    instance.uid !== excludeUid && Number(instance.port) === normalizedPort
  ));
};

export const getConfiguredMockServerPorts = (instances, { excludeUid } = {}) => (
  instances
    .filter((instance) => instance.uid !== excludeUid)
    .map((instance) => Number(instance.port))
    .filter((port) => port >= 1 && port <= 65535)
);

export const checkMockServerPortAvailable = async (port, instances, { excludeUid } = {}) => {
  const result = await window.ipcRenderer.invoke('renderer:mock-server-check-port', {
    port: Number(port),
    mockServerUid: excludeUid || null,
    additionalUsedPorts: getConfiguredMockServerPorts(instances, { excludeUid })
  });

  if (!result?.success) {
    throw new Error(result?.error || 'Failed to check port availability');
  }

  return result;
};

export const getMockServerPortError = (portCheck, port) => {
  if (!portCheck || portCheck.available) {
    return null;
  }

  const normalizedPort = Number(port);

  if (portCheck.reason === 'system') {
    return `Port ${normalizedPort} is already in use on this system.`;
  }

  if (portCheck.reason === 'bruno' || portCheck.reason === 'bruno-config') {
    return `Port ${normalizedPort} is already used by another mock server in Bruno.`;
  }

  return 'Port must be between 1 and 65535.';
};

export const suggestAvailableMockServerPort = async (instances, { excludeUid, startPort } = {}) => {
  const localPort = suggestNextMockServerPort(instances, { excludeUid });
  const result = await window.ipcRenderer.invoke('renderer:mock-server-suggest-port', {
    startPort: startPort || localPort,
    additionalUsedPorts: getConfiguredMockServerPorts(instances, { excludeUid })
  });

  if (result?.success && result.port) {
    return result.port;
  }

  return localPort;
};

export const cloneMockServerInstancePayload = (sourceInstance, { name, port, workspaceUid }) => (
  createMockServerInstance({
    name,
    sourceType: sourceInstance.sourceType,
    collectionUid: sourceInstance.collectionUid,
    collectionPathname: sourceInstance.collectionPathname,
    specPath: sourceInstance.specPath,
    port,
    globalDelay: sourceInstance.globalDelay,
    workspaceUid: workspaceUid || sourceInstance.workspaceUid
  })
);
