const { ipcMain } = require('electron');
const { removeDeletedAndListRecentCollections } = require('../app/recent-collections');

const registerRecentCollectionsIpc = () => {
  ipcMain.handle('renderer:recent-collections:remove-deleted-and-list', () => removeDeletedAndListRecentCollections());
};

module.exports = { registerRecentCollectionsIpc };
