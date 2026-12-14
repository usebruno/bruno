const fs = require('node:fs');
const path = require('node:path');
const { ipcMain, BrowserWindow } = require('electron');
const { SearchService } = require('../services/search');
const { defaultClassify } = require('../utils/mount');
const { getSearchIndex } = require('../services/search-index');

const service = new SearchService();

const isSearchablePath = (relativePath) => {
  if (typeof relativePath !== 'string' || path.isAbsolute(relativePath) || relativePath.split(/[\\/]/).includes('..')) {
    return false;
  }
  const type = defaultClassify(relativePath)?.type;
  return type === 'request' || type === 'folder';
};

const COLLECTION_CONFIG_FILES = ['bruno.json', 'opencollection.yml'];

const isCollectionRoot = (root) => COLLECTION_CONFIG_FILES.some((file) => fs.existsSync(path.join(root, file)));

const searchCollections = (event, { roots, query, ignore, id } = {}) => {
  if (typeof query !== 'string') throw new Error('Search query must be a string');
  if (!Array.isArray(roots) || !roots.every((root) => typeof root === 'string' && path.isAbsolute(root))) {
    throw new Error('Search roots must be absolute collection paths');
  }
  if (!roots.every(isCollectionRoot)) {
    throw new Error('Search roots must be Bruno collection folders');
  }
  if (id !== undefined && !(Number.isInteger(id) && id > 0)) {
    throw new Error('Search id must be a positive integer');
  }

  const win = BrowserWindow.fromWebContents(event.sender);
  return service.search({ roots, query, ignore, id }, (message) => {
    if (!win || win.isDestroyed()) return;
    win.webContents.send('main:search-results', message);
  });
};

const resolveSearchWindow = (_event, { id, collectionPath, relativePaths } = {}) => {
  if (!Number.isInteger(id)) throw new Error('Search id must be an integer');
  if (typeof collectionPath !== 'string' || !path.isAbsolute(collectionPath)) {
    throw new Error('Collection path must be absolute');
  }
  if (!Array.isArray(relativePaths) || !relativePaths.every(isSearchablePath)) {
    throw new Error('Window paths must be request or folder files inside the collection');
  }

  return service.resolveWindow({ id, collectionPath: path.resolve(collectionPath), relativePaths });
};

const registerSearchIpc = () => {
  ipcMain.handle('renderer:search-collections', searchCollections);
  ipcMain.handle('renderer:search-window', resolveSearchWindow);
  ipcMain.handle('renderer:search-cancel', () => service.cancel());
  ipcMain.handle('datastore:search-index:search_index_size', () => getSearchIndex().size());
  ipcMain.handle('datastore:search-index:search_index_clear', () => getSearchIndex().clear());
};

const shutdown = () => service.shutdown();

module.exports = { registerSearchIpc, shutdown };
