jest.mock('electron', () => ({
  ipcMain: { handle: jest.fn(), on: jest.fn() },
  app: {
    on: jest.fn(),
    getPath: jest.fn(() => require('node:os').tmpdir()),
    getVersion: jest.fn(() => '1.0.0')
  }
}));

const fakeWindow = {
  isDestroyed: () => false,
  webContents: { isDestroyed: () => false, send: jest.fn() }
};

describe('ws-event-handlers', () => {
  let app;
  let ipcMain;
  let getWsClient;
  let registerWsEventHandlers;

  beforeEach(() => {
    jest.resetModules();
    ({ app, ipcMain } = require('electron'));
    fakeWindow.webContents.send.mockClear();
    ({ getWsClient, registerWsEventHandlers } = require('./ws-event-handlers'));
  });

  it('returns the instance created at register time, not a require-time snapshot', () => {
    expect(getWsClient()).toBeUndefined();

    registerWsEventHandlers(fakeWindow);

    expect(typeof getWsClient()?.closeForCollection).toBe('function');
  });

  it('clears leftover websocket connections on window-all-closed', () => {
    registerWsEventHandlers(fakeWindow);
    const clearAllConnections = jest.spyOn(getWsClient(), 'clearAllConnections');
    const handler = app.on.mock.calls.find(([event]) => event === 'window-all-closed')?.[1];

    handler();

    expect(clearAllConnections).toHaveBeenCalled();
  });

  describe('Network history events', () => {
    const item = {
      uid: 'request',
      request: {
        url: 'ws://localhost:9000/echo',
        body: { mode: 'ws', ws: [{ content: '' }, { content: 'hello', type: 'raw' }] }
      }
    };
    const collection = { uid: 'collection', items: [], brunoConfig: {} };
    const invoke = (channel, args) => ipcMain.handle.mock.calls.find(([name]) => name === channel)[1]({}, args);

    beforeEach(() => {
      registerWsEventHandlers(fakeWindow);
    });

    it.each(['connecting', 'connected'])('reports a non-empty send on a %s socket with the caller’s generation', async (status) => {
      jest.spyOn(getWsClient(), 'connectionStatus').mockReturnValue(status);
      const queueMessage = jest.spyOn(getWsClient(), 'queueMessage').mockImplementation(() => {});

      await expect(invoke('renderer:ws:queue-message', { item, collection, selectedMessageIndex: 1, networkGeneration: 3 }))
        .resolves.toEqual({ success: true });

      expect(queueMessage).toHaveBeenCalledWith(item.uid, collection.uid, 'hello', 'raw');
      expect(fakeWindow.webContents.send).toHaveBeenCalledWith('main:ws:message-queued', item.uid, collection.uid, {
        url: item.request.url,
        networkGeneration: 3,
        timestamp: expect.any(Number)
      });
    });

    it('does not report an empty send or a send after the socket is gone', async () => {
      const connectionStatus = jest.spyOn(getWsClient(), 'connectionStatus').mockReturnValue('connected');
      const args = { item, collection, selectedMessageIndex: 0, networkGeneration: 3 };

      await invoke('renderer:ws:queue-message', args);
      connectionStatus.mockReturnValue('disconnected');
      await invoke('renderer:ws:queue-message', { ...args, selectedMessageIndex: 1 });

      expect(fakeWindow.webContents.send).not.toHaveBeenCalled();
    });

    it('does not re-report a handshake when a new start reuses the same socket', async () => {
      jest.spyOn(getWsClient(), 'startConnection').mockResolvedValue({});
      const args = { request: item, collection, settings: {} };

      await invoke('renderer:ws:start-connection', { ...args, options: { connectOnly: true, networkGeneration: 0 } });
      await invoke('renderer:ws:start-connection', { ...args, options: { connectOnly: true, networkGeneration: 1 } });

      expect(fakeWindow.webContents.send).toHaveBeenCalledTimes(1);
      expect(fakeWindow.webContents.send).toHaveBeenCalledWith('main:ws:request', item.uid, collection.uid, expect.any(Object), 0);
    });
  });
});
