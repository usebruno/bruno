jest.mock('electron', () => ({
  ipcMain: { handle: jest.fn(), on: jest.fn() },
  app: { getPath: jest.fn(() => require('node:os').tmpdir()), getVersion: jest.fn(() => '1.0.0'), on: jest.fn() },
  dialog: {},
  BrowserWindow: { getAllWindows: jest.fn(() => []) }
}));

jest.mock('../../src/ipc/network/axios-instance', () => ({ makeAxiosInstance: jest.fn() }));

const os = require('node:os');
const path = require('node:path');
const { makeAxiosInstance } = require('../../src/ipc/network/axios-instance');
const { ipcMain } = require('electron');
const registerNetworkIpc = require('../../src/ipc/network');

describe('renderer:run-collection-folder', () => {
  const mainWindow = { webContents: { send: jest.fn() }, isDestroyed: () => false };

  let handlers;

  beforeAll(() => {
    registerNetworkIpc(mainWindow);
    handlers = new Map(ipcMain.handle.mock.calls);
  });

  beforeEach(() => {
    mainWindow.webContents.send.mockClear();
    makeAxiosInstance.mockClear();
  });

  it.each([undefined, '', 42])('rejects a run without a workspace uid %p before running anything', async (workspaceUid) => {
    const run = handlers.get('renderer:run-collection-folder');

    await expect(run({}, null, { uid: 'col-1', pathname: '/tmp/col' }, null, {}, false, 0, {}, [], workspaceUid))
      .rejects.toThrow('A run needs a workspace');
    expect(mainWindow.webContents.send).not.toHaveBeenCalled();
  });

  it.each([
    ['bru.runner.setNextRequest("last");', ['first', 'last']],
    ['bru.runner.setNextRequest(null);', ['first']],
    ['bru.runner.stopExecution();', ['first']],
    ['', ['first', 'middle', 'last']]
  ])('applies %p after skipRequest without sending the skipped requests', async (control, expected) => {
    const run = handlers.get('renderer:run-collection-folder');
    const collectionPath = path.join(os.tmpdir(), 'col-1');
    const items = ['first', 'middle', 'last'].map((name, index) => ({
      uid: name,
      name,
      seq: index + 1,
      type: 'http-request',
      pathname: path.join(collectionPath, `${name}.bru`),
      request: {
        method: 'GET',
        url: 'https://example.com',
        body: { mode: 'none' },
        auth: { mode: 'none' },
        script: { req: `bru.runner.skipRequest(); ${index === 0 ? control : ''}` }
      }
    }));
    const collection = { uid: 'col-1', pathname: collectionPath, securityConfig: { jsSandboxMode: 'developer' }, items };

    await run({}, null, collection, undefined, {}, false, 0, {}, [], 'workspace');

    const events = mainWindow.webContents.send.mock.calls
      .filter(([channel]) => channel === 'main:run-folder-event')
      .map(([, event]) => event);
    expect(events.filter((event) => event.type === 'runner-request-skipped').map((event) => event.itemUid)).toEqual(expected);
    expect(events.at(-1).type).toBe('testrun-ended');
    expect(events.at(-1).error).toBeUndefined();
    expect(makeAxiosInstance).not.toHaveBeenCalled();
  });
});
