jest.mock('electron', () => ({
  ipcMain: { handle: jest.fn(), on: jest.fn() },
  app: { getPath: jest.fn(() => require('node:os').tmpdir()), getVersion: jest.fn(() => '1.0.0'), on: jest.fn() },
  dialog: {},
  BrowserWindow: { getAllWindows: jest.fn(() => []) }
}));

const { ipcMain } = require('electron');
const registerNetworkIpc = require('../../src/ipc/network');

describe('renderer:run-collection-folder', () => {
  const mainWindow = { webContents: { send: jest.fn() }, isDestroyed: () => false };

  let handlers;

  beforeAll(() => {
    registerNetworkIpc(mainWindow);
    handlers = new Map(ipcMain.handle.mock.calls);
  });

  it.each([undefined, '', 42])('rejects a run without a workspace uid %p before running anything', async (workspaceUid) => {
    const run = handlers.get('renderer:run-collection-folder');

    await expect(run({}, null, { uid: 'col-1', pathname: '/tmp/col' }, null, {}, false, 0, {}, [], workspaceUid))
      .rejects.toThrow('A run needs a workspace');
    expect(mainWindow.webContents.send).not.toHaveBeenCalled();
  });
});
