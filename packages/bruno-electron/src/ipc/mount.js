const { ipcMain, BrowserWindow } = require('electron');
const { MountManager } = require('../services/mount');
const { checkpoint, createSpan } = require('../utils/benchmark');

const manager = new MountManager();

const registerMountIpc = () => {
  ipcMain.handle(
    'renderer:mount-collection-v2',
    async (event, { collectionUid, collectionPathname, brunoConfig }) => {
      const span = createSpan('mount-collection-v2', { collectionPathname });
      checkpoint('mount-collection-start', { collectionPathname });

      try {
        const win = BrowserWindow.fromWebContents(event.sender);
        const send = (channel, payload) => {
          if (!win || win.isDestroyed?.()) return;
          win.webContents.send(channel, payload);
        };
        const emit = {
          tree: (tree) => send('main:collection-tree-loaded', { collectionUid, tree }),
          loading: (isLoading) => send('main:collection-loading-state-updated-v2', { collectionUid, isLoading }),
          config: (brunoConfig) => send('main:bruno-config-update-v2', { collectionUid, brunoConfig }),
          mounted: () => send('main:collection-mounted', { collectionUid }),
          mountFailed: (error) => send('main:collection-mounted', { collectionUid, error: error?.message || 'Failed to mount collection' })
        };
        const result = await manager.mount({ win, collectionPath: collectionPathname, collectionUid, brunoConfig, emit });

        checkpoint('mount-collection-end', { collectionPathname });
        return result;
      } finally {
        span.stop();
      }
    }
  );
};

const unmount = (collectionUid) => manager.unmount(collectionUid);
const isMounted = (collectionUid) => manager.isMounted(collectionUid);
const shutdown = (opts) => manager.shutdown(opts);
const clearCollectionIndex = (collectionPath) => manager.clearCollectionIndex(collectionPath);
const moveCollectionIndex = (fromPath, toPath) => manager.moveCollectionIndex(fromPath, toPath);
const pruneMissingCollectionIndexes = () => manager.pruneMissingCollectionIndexes();

const getMountedCollection = (collectionUid) => manager.getMountedEntry(collectionUid);

module.exports = {
  registerMountIpc,
  unmount,
  isMounted,
  shutdown,
  clearCollectionIndex,
  moveCollectionIndex,
  pruneMissingCollectionIndexes,
  getMountedCollection
};
