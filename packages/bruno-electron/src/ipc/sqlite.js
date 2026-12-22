const { ipcMain } = require('electron');
const { MAX_PREVIEW_SIZE_LIMIT_MB } = require('@usebruno/common');
const { getPreferences } = require('../store/preferences');
const { getStatements } = require('../services/sqlite');
const { requestLogs } = require('../services/request-logs');

// Mirrored in bruno-app's utils/request-logs, whose live reads run again on it.
const REQUEST_LOGS_CHANGED = 'main:request-logs-changed';

const notifyRequestLogsChanged = (mainWindow, change) => mainWindow.webContents.send(REQUEST_LOGS_CHANGED, change);

const notifyIfStored = (mainWindow, stored, change) => {
  if (stored && !mainWindow.isDestroyed()) {
    notifyRequestLogsChanged(mainWindow, change);
  }
};

const requireUid = (value, name) => {
  if (typeof value !== 'string' || value === '') {
    throw new Error(`${name} must be a non-empty string`);
  }
  return value;
};

const resolveMaxPreviewSizeMB = (value) => (Number.isFinite(value) && value > 0
  ? Math.min(value, MAX_PREVIEW_SIZE_LIMIT_MB)
  : getPreferences().response.maxPreviewSizeMB);

// Each read runs synchronously on the main process, so a page stays small however deep the history is.
// Mirrored in bruno-app's utils/request-logs (REQUEST_LOGS_PAGE_LENGTH), which every paged hook is given.
const MAX_PAGE_LENGTH = 200;

const requireLimit = (value) => {
  if (!Number.isSafeInteger(value) || value < 1 || value > MAX_PAGE_LENGTH) {
    throw new Error(`limit must be an integer from 1 to ${MAX_PAGE_LENGTH}`);
  }
  return value;
};

const requireIndex = (value, name) => {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(`${name} must be a non-negative integer`);
  }
  return value;
};

const MAX_METHODS = 32;

const requireMethods = (value) => {
  if (!Array.isArray(value) || value.length > MAX_METHODS || !value.every((method) => typeof method === 'string' && method !== '')) {
    throw new Error(`methods must be a list of at most ${MAX_METHODS} method names`);
  }
  return value;
};

const requirePage = (params) => ({ offset: requireIndex(params?.offset, 'offset'), limit: requireLimit(params?.limit) });

const requireRun = (params) => ({
  workspaceUid: requireUid(params?.workspace_uid, 'workspace_uid'),
  collectionUid: requireUid(params?.collection_uid, 'collection_uid'),
  iterationIndex: requireIndex(params?.iteration_index, 'iteration_index')
});

const clearCollectionRunnerEntries = (params) => {
  const collectionUid = requireUid(params?.collection_uid, 'collection_uid');
  return requestLogs.runner.clear(collectionUid);
};

const readRequestLog = (params) => {
  const requestUid = requireUid(params?.request_uid, 'request_uid');
  return requestLogs.read(requestUid, { maxPreviewSizeMB: resolveMaxPreviewSizeMB(params.max_preview_size_mb) });
};

const readRequestLogSummary = (params) => requestLogs.readSummary(requireUid(params?.request_uid, 'request_uid'));

const listRunnerEntries = (params) => requestLogs.runner.list({ ...requireRun(params), ...requirePage(params) });

const readRunnerEntry = (params) => requestLogs.runner.get({ ...requireRun(params), requestUid: requireUid(params?.request_uid, 'request_uid') });

const requireItem = (params) => ({
  collectionUid: requireUid(params?.collection_uid, 'collection_uid'),
  itemUid: requireUid(params?.item_uid, 'item_uid')
});

const listTimelineEntries = (params) => requestLogs.timeline.list({ ...requireItem(params), ...requirePage(params) });

const readTimelineEntry = (params) => requestLogs.timeline.get({ ...requireItem(params), requestUid: requireUid(params?.request_uid, 'request_uid') });

const listNetworkEntries = (params) => requestLogs.network.list({ methods: requireMethods(params?.methods), ...requirePage(params) });

const readNetworkEntry = (params) => requestLogs.network.get({ methods: requireMethods(params?.methods), requestUid: requireUid(params?.request_uid, 'request_uid') });

const clearAndNotify = async (mainWindow, clearEntries) => {
  await clearEntries();
  notifyRequestLogsChanged(mainWindow);
};

const clearItemTimelineEntries = (mainWindow, params) => {
  const { collectionUid, itemUid } = requireItem(params);
  return clearAndNotify(mainWindow, () => requestLogs.timeline.clear(collectionUid, itemUid));
};

const clearNetworkEntries = (mainWindow) => clearAndNotify(mainWindow, () => requestLogs.network.clear());

const listHistoryEntries = (params) => requestLogs.history.list({ workspaceUid: requireUid(params?.workspace_uid, 'workspace_uid'), ...requirePage(params) });

const readHistoryEntry = (params) => requestLogs.history.get({
  workspaceUid: requireUid(params?.workspace_uid, 'workspace_uid'),
  requestUid: requireUid(params?.request_uid, 'request_uid')
});

const clearWorkspaceHistoryEntries = (mainWindow, params) => {
  const workspaceUid = requireUid(params?.workspace_uid, 'workspace_uid');
  return clearAndNotify(mainWindow, () => requestLogs.history.clear(workspaceUid));
};

const registerSqliteIpc = (mainWindow) => {
  ipcMain.handle('datastore:file-index:file_index_size', () => {
    return Number(getStatements().execute('file_index_size')?.bytes ?? 0);
  });

  ipcMain.handle('datastore:file-index:file_index_clear', () => {
    return getStatements().execute('file_index_clear');
  });

  ipcMain.handle('datastore:runner_entries:delete_collection_runner_entries', (_event, params) => clearCollectionRunnerEntries(params));
  ipcMain.handle('datastore:request_logs:get_request_log', (_event, params) => readRequestLog(params));
  ipcMain.handle('datastore:request_logs:get_request_log_summary', (_event, params) => readRequestLogSummary(params));
  ipcMain.handle('datastore:runner_entries:list_runner_entries', (_event, params) => listRunnerEntries(params));
  ipcMain.handle('datastore:runner_entries:get_runner_entry', (_event, params) => readRunnerEntry(params));
  ipcMain.handle('datastore:timeline_entries:list_timeline_entries', (_event, params) => listTimelineEntries(params));
  ipcMain.handle('datastore:timeline_entries:get_timeline_entry', (_event, params) => readTimelineEntry(params));
  ipcMain.handle('datastore:network_entries:list_network_entries', (_event, params) => listNetworkEntries(params));
  ipcMain.handle('datastore:network_entries:get_network_entry', (_event, params) => readNetworkEntry(params));
  ipcMain.handle('datastore:timeline_entries:delete_item_timeline_entries', (_event, params) => clearItemTimelineEntries(mainWindow, params));
  ipcMain.handle('datastore:network_entries:delete_all_network_entries', () => clearNetworkEntries(mainWindow));
  ipcMain.handle('datastore:history_entries:list_history_entries', (_event, params) => listHistoryEntries(params));
  ipcMain.handle('datastore:history_entries:get_history_entry', (_event, params) => readHistoryEntry(params));
  ipcMain.handle('datastore:history_entries:delete_workspace_history_entries', (_event, params) => clearWorkspaceHistoryEntries(mainWindow, params));
};

module.exports = {
  registerSqliteIpc,
  notifyRequestLogsChanged,
  notifyIfStored,
  clearCollectionRunnerEntries,
  readRequestLog,
  readRequestLogSummary,
  listRunnerEntries,
  readRunnerEntry,
  listTimelineEntries,
  readTimelineEntry,
  listNetworkEntries,
  readNetworkEntry,
  clearItemTimelineEntries,
  clearNetworkEntries,
  listHistoryEntries,
  readHistoryEntry,
  clearWorkspaceHistoryEntries
};
