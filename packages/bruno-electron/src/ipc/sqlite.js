const { ipcMain } = require('electron');
const { MAX_PREVIEW_SIZE_LIMIT_MB } = require('@usebruno/common');
const { getPreferences } = require('../store/preferences');
const { getStatements, transaction } = require('../services/sqlite');
const { runnerExchanges } = require('../services/runner-exchange');
const { removeDeletedAndListRecentCollections } = require('../app/recent-collections');
const { requestExchanges } = require('../services/request-exchange');
const { singleRequestEntries } = require('../services/single-request-entries');

// Mirrored in bruno-app's hooks/useStoredEntries, whose live reads run again on it.
const REQUEST_EXCHANGES_CHANGED = 'main:request-exchanges-changed';

const notifyRequestExchangesChanged = (mainWindow) => mainWindow.webContents.send(REQUEST_EXCHANGES_CHANGED);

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
// Mirrored in bruno-app's hooks/useStoredEntries.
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
    transaction(clearEntries);
    await requestExchanges.sweep();
    notifyRequestExchangesChanged(mainWindow);
  };

  ipcMain.handle('datastore:file-index:file_index_size', () => {
    return Number(getStatements().execute('file_index_size')?.bytes ?? 0);
  });

  ipcMain.handle('datastore:file-index:file_index_clear', () => {
    return getStatements().execute('file_index_clear');
  });

  ipcMain.handle('datastore:runner_responses:get_runner_response', (_event, params) => {
    const request_uid = requireUid(params?.request_uid, 'request_uid');
    return runnerExchanges.read(request_uid, resolveMaxPreviewSizeMB(params.max_preview_size_mb));
  });

  ipcMain.handle('datastore:runner_responses:delete_runner_responses_for_collection', (_event, params) => {
    const collection_uid = requireUid(params?.collection_uid, 'collection_uid');
    return runnerExchanges.clearForCollection(collection_uid);
  });

  ipcMain.handle('datastore:recent_collections:list_recent_collections', () => {
    return removeDeletedAndListRecentCollections();
  });

  ipcMain.handle('datastore:request_exchanges:get_request_exchange', (_event, params) => {
    const request_uid = requireUid(params?.request_uid, 'request_uid');
    return requestExchanges.read(request_uid);
  });

  ipcMain.handle('datastore:single_request_entries:list_timeline_single_request_entries', (_event, params) => {
    const collection_uid = requireUid(params?.collection_uid, 'collection_uid');
    const item_uid = requireUid(params?.item_uid, 'item_uid');
    return getStatements().execute('list_timeline_single_request_entries', { collection_uid, item_uid, ...requirePage(params) });
  });

  ipcMain.handle('datastore:single_request_entries:list_network_single_request_entries', (_event, params) => {
    const workspace_uid = requireUid(params?.workspace_uid, 'workspace_uid');
    return getStatements().execute('list_network_single_request_entries', { workspace_uid, ...requirePage(params) });
  });

  ipcMain.handle('datastore:single_request_entries:clear_timeline_single_request_entries', (_event, params) => {
    const collection_uid = requireUid(params?.collection_uid, 'collection_uid');
    const item_uid = requireUid(params?.item_uid, 'item_uid');
    return clearAndNotify(() => singleRequestEntries.clearTimeline(collection_uid, item_uid));
  });

  ipcMain.handle('datastore:single_request_entries:clear_network_single_request_entries', (_event, params) => {
    const workspace_uid = requireUid(params?.workspace_uid, 'workspace_uid');
    return clearAndNotify(() => singleRequestEntries.clearNetwork(workspace_uid));
  });
};

module.exports = { registerSqliteIpc, notifyRequestExchangesChanged };
