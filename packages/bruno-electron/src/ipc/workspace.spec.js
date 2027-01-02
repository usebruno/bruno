const { ipcMain } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const jsyaml = require('js-yaml');

jest.mock('electron', () => {
  const handlers = {};
  return {
    ipcMain: {
      handle: jest.fn((channel, handler) => {
        handlers[channel] = handler;
      }),
      on: jest.fn(),
      _getHandler: (channel) => handlers[channel]
    },
    app: {
      getPath: jest.fn(() => require('node:os').tmpdir()),
      getVersion: jest.fn(() => '2.0.0')
    },
    dialog: {}
  };
});

jest.mock('../app/collection-watcher', () => ({
  removeWatcher: jest.fn()
}));

jest.mock('./mount', () => ({
  unmount: jest.fn(async () => {}),
  clearCollectionIndex: jest.fn()
}));

jest.mock('../app/recent-collections', () => ({
  removeRecentCollections: jest.fn()
}));

jest.mock('../utils/delete-workspace', () => ({
  deleteWorkspaceFolder: jest.fn()
}));

jest.mock('../services/request-logs', () => ({
  requestLogs: { removeWorkspace: jest.fn(async () => {}) }
}));
jest.mock('../services/collection-runs', () => ({
  collectionRuns: { removeWorkspace: jest.fn(async () => {}) }
}));
jest.mock('./sqlite', () => ({ notifyRequestLogsChanged: jest.fn() }));

const registerWorkspaceIpc = require('./workspace');
const { removeRecentCollections } = require('../app/recent-collections');
const { deleteWorkspaceFolder } = require('../utils/delete-workspace');
const { requestLogs } = require('../services/request-logs');
const { collectionRuns } = require('../services/collection-runs');
const { notifyRequestLogsChanged } = require('./sqlite');
const { getWorkspaceUid } = require('../utils/workspace-config');

describe('IPC workspace handlers', () => {
  let mainWindow;

  beforeEach(() => {
    jest.clearAllMocks();
    mainWindow = { webContents: { send: jest.fn() } };
    registerWorkspaceIpc(mainWindow, null);
  });

  describe('renderer:delete-workspace', () => {
    const workspacePath = path.join(os.tmpdir(), 'team-workspace');
    const deleteWorkspace = () => ipcMain._getHandler('renderer:delete-workspace')({}, workspacePath);

    it('removes the stored requests of the workspace once its folder is deleted, and tells the renderer', async () => {
      deleteWorkspaceFolder.mockResolvedValue({ success: true, detachedPaths: [] });

      await expect(deleteWorkspace()).resolves.toEqual({ success: true, detachedPaths: [] });
      expect(collectionRuns.removeWorkspace).toHaveBeenCalledWith(getWorkspaceUid(workspacePath));
      expect(requestLogs.removeWorkspace).toHaveBeenCalledWith(getWorkspaceUid(workspacePath));
      expect(notifyRequestLogsChanged).toHaveBeenCalledWith(mainWindow);
    });

    it('keeps the stored requests when the folder could not be deleted', async () => {
      deleteWorkspaceFolder.mockResolvedValue({ success: false, error: 'trash failed', detachedPaths: [] });

      await deleteWorkspace();

      expect(collectionRuns.removeWorkspace).not.toHaveBeenCalled();
      expect(requestLogs.removeWorkspace).not.toHaveBeenCalled();
    });

    it('still reports the deleted folder when removing its stored requests fails', async () => {
      deleteWorkspaceFolder.mockResolvedValue({ success: true, detachedPaths: [] });
      requestLogs.removeWorkspace.mockRejectedValueOnce(new Error('disk full'));
      jest.spyOn(console, 'error').mockImplementation(() => {});

      await expect(deleteWorkspace()).resolves.toEqual({ success: true, detachedPaths: [] });
      expect(notifyRequestLogsChanged).not.toHaveBeenCalled();
      console.error.mockRestore();
    });

    it('still removes the stored requests when removing the runs fails', async () => {
      deleteWorkspaceFolder.mockResolvedValue({ success: true, detachedPaths: [] });
      collectionRuns.removeWorkspace.mockRejectedValueOnce(new Error('disk full'));
      jest.spyOn(console, 'error').mockImplementation(() => {});

      await expect(deleteWorkspace()).resolves.toEqual({ success: true, detachedPaths: [] });
      expect(requestLogs.removeWorkspace).toHaveBeenCalledWith(getWorkspaceUid(workspacePath));
      expect(notifyRequestLogsChanged).toHaveBeenCalledWith(mainWindow);
      console.error.mockRestore();
    });
  });

  describe('renderer:remove-collection-from-workspace', () => {
    let workspacePath;
    let ordersCollection;
    let removeCollectionFromWorkspaceHandler;

    beforeEach(() => {
      workspacePath = fs.mkdtempSync(path.join(os.tmpdir(), 'bruno-workspace-'));
      ordersCollection = path.join(workspacePath, 'collections', 'orders');
      fs.mkdirSync(ordersCollection, { recursive: true });
      fs.writeFileSync(path.join(ordersCollection, 'bruno.json'), JSON.stringify({ version: '1', name: 'Orders API', type: 'collection' }));
      fs.writeFileSync(path.join(workspacePath, 'workspace.yml'), jsyaml.dump({
        opencollection: '1.0.0',
        info: { name: 'Team', type: 'workspace' },
        collections: [{ name: 'Orders API', path: 'collections/orders' }]
      }));
      removeCollectionFromWorkspaceHandler = ipcMain._getHandler('renderer:remove-collection-from-workspace');
    });

    afterEach(() => {
      fs.rmSync(workspacePath, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    });

    it('forgets the Recents row of a collection whose files it deletes', async () => {
      await removeCollectionFromWorkspaceHandler({}, 'team-uid', workspacePath, ordersCollection, { deleteFiles: true });

      expect(fs.existsSync(ordersCollection)).toBe(false);
      expect(removeRecentCollections).toHaveBeenCalledWith([ordersCollection]);
    });

    it('keeps the Recents row of a collection it only removes from the workspace', async () => {
      await removeCollectionFromWorkspaceHandler({}, 'team-uid', workspacePath, ordersCollection);

      expect(fs.existsSync(ordersCollection)).toBe(true);
      expect(removeRecentCollections).not.toHaveBeenCalled();
    });
  });
});
