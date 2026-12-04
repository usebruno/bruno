const { ipcMain } = require('electron');
const { MAX_PREVIEW_SIZE_LIMIT_MB } = require('@usebruno/common');
const { getPreferences } = require('../store/preferences');
const { getStatements } = require('../services/sqlite');
const { readRunnerExchange, clearRunnerResponses } = require('../services/runner-exchange');
const recentCollections = require('../services/recent-collections');
const { getRequestHistory, deleteRequestHistory } = require('../services/request-history');

const requireUid = (value, name) => {
  if (typeof value !== 'string' || value === '') {
    throw new Error(`${name} must be a non-empty string`);
  }
  return value;
};

const resolveMaxPreviewSizeMB = (value) => (Number.isFinite(value) && value > 0
  ? Math.min(value, MAX_PREVIEW_SIZE_LIMIT_MB)
  : getPreferences().response.maxPreviewSizeMB);

const handleGetRequestHistory = (event, params) =>
  getRequestHistory(event.sender.id, requireUid(params?.id, 'id'));

const handleDeleteRequestHistory = (event, params) => {
  const { ids } = params ?? {};
  if (!Array.isArray(ids) || ids.length > 100) throw new Error('Expected at most 100 history IDs');
  return deleteRequestHistory(event.sender.id, ids.map((id) => requireUid(id, 'id')));
};

const registerSqliteIpc = () => {
  ipcMain.handle('datastore:file-index:file_index_size', () => {
    return getStatements().execute('file_index_size');
  });

  ipcMain.handle('datastore:file-index:file_index_clear', () => {
    return getStatements().execute('file_index_clear');
  });

  ipcMain.handle('datastore:runner_responses:get_runner_response', (_event, params) => {
    const request_uid = requireUid(params?.request_uid, 'request_uid');
    return readRunnerExchange(request_uid, resolveMaxPreviewSizeMB(params.max_preview_size_mb));
  });

  ipcMain.handle('datastore:runner_responses:delete_runner_responses_for_collection', (_event, params) => {
    const collection_uid = requireUid(params?.collection_uid, 'collection_uid');
    return clearRunnerResponses(collection_uid);
  });

  ipcMain.handle('datastore:recent_collections:list_recent_collections', () => {
    return recentCollections.list();
  });

  ipcMain.handle('datastore:request_history:get_request_history', handleGetRequestHistory);
  ipcMain.handle('datastore:request_history:delete_request_history', handleDeleteRequestHistory);
};

module.exports = { registerSqliteIpc, handleGetRequestHistory, handleDeleteRequestHistory };
