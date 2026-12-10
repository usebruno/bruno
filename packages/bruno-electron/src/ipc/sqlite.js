const { ipcMain } = require('electron');
const { MAX_PREVIEW_SIZE_LIMIT_MB } = require('@usebruno/common');
const { getPreferences } = require('../store/preferences');
const { getStatements } = require('../services/sqlite');
const recentCollections = require('../services/recent-collections');
const { requestLogs } = require('../services/request-logs');

// Mirrored in bruno-app's utils/request-logs, whose live reads run again on it.
const REQUEST_LOGS_CHANGED = 'main:request-logs-changed';

const notifyRequestLogsChanged = (mainWindow) => mainWindow.webContents.send(REQUEST_LOGS_CHANGED);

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
// Mirrored in bruno-app's hooks/usePagedEntries.
const MAX_PAGE_LENGTH = 200;

const requireLimit = (value) => {
  if (!Number.isSafeInteger(value) || value < 1 || value > MAX_PAGE_LENGTH) {
    throw new Error(`limit must be an integer from 1 to ${MAX_PAGE_LENGTH}`);
  }
  return value;
};

const requireOffset = (value) => {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error('offset must be a non-negative integer');
  }
  return value;
};

const requirePage = (params) => ({ offset: requireOffset(params?.offset), limit: requireLimit(params?.limit) });

const registerSqliteIpc = (mainWindow) => {
  const clearAndNotify = async (clearEntries) => {
    await clearEntries();
    notifyRequestLogsChanged(mainWindow);
  };

  ipcMain.handle('datastore:file-index:file_index_size', () => {
    return Number(getStatements().execute('file_index_size')?.bytes ?? 0);
  });

  ipcMain.handle('datastore:file-index:file_index_clear', () => {
    return getStatements().execute('file_index_clear');
  });

  ipcMain.handle('datastore:runner_entries:delete_collection_runner_entries', (_event, params) => {
    const collection_uid = requireUid(params?.collection_uid, 'collection_uid');
    return requestLogs.runner.clear(collection_uid);
  });

  ipcMain.handle('datastore:recent_collections:list_recent_collections', () => {
    return recentCollections.list();
  });

  ipcMain.handle('datastore:request_logs:get_request_log', (_event, params) => {
    const request_uid = requireUid(params?.request_uid, 'request_uid');
    return requestLogs.read(request_uid, { maxPreviewSizeMB: resolveMaxPreviewSizeMB(params.max_preview_size_mb) });
  });

  ipcMain.handle('datastore:timeline_entries:list_timeline_entries', (_event, params) => {
    const collectionUid = requireUid(params?.collection_uid, 'collection_uid');
    const itemUid = requireUid(params?.item_uid, 'item_uid');
    return requestLogs.timeline.list({ collectionUid, itemUid, ...requirePage(params) });
  });

  ipcMain.handle('datastore:network_entries:list_network_entries', (_event, params) => {
    return requestLogs.network.list(requirePage(params));
  });

  ipcMain.handle('datastore:timeline_entries:delete_item_timeline_entries', (_event, params) => {
    const collectionUid = requireUid(params?.collection_uid, 'collection_uid');
    const itemUid = requireUid(params?.item_uid, 'item_uid');
    return clearAndNotify(() => requestLogs.timeline.clear(collectionUid, itemUid));
  });

  ipcMain.handle('datastore:network_entries:delete_all_network_entries', () => {
    return clearAndNotify(() => requestLogs.network.clear());
  });
};

module.exports = { registerSqliteIpc, notifyRequestLogsChanged };
