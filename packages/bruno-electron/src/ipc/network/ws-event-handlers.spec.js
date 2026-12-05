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
  let getWsClient;
  let registerWsEventHandlers;

  beforeEach(() => {
    jest.resetModules();
    ({ app } = require('electron'));
    app.on.mockClear();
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
});

describe('queueWsMessage', () => {
  const item = {
    uid: 'request',
    request: {
      url: 'ws://localhost:9000/echo',
      body: { mode: 'ws', ws: [{ content: '' }, { content: 'hello', type: 'raw' }] }
    }
  };
  const collection = { uid: 'collection', items: [], brunoConfig: {} };
  const networkContext = { workspaceUid: 'workspace', clearedAt: 42 };
  const params = { item, collection, selectedMessageIndex: 1, networkContext };
  let queueWsMessage;
  let wsClient;
  let sendEvent;

  beforeEach(() => {
    ({ queueWsMessage } = require('./ws-event-handlers'));
    wsClient = {
      connectionStatus: jest.fn().mockReturnValue('connected'),
      queueMessage: jest.fn()
    };
    sendEvent = jest.fn();
  });

  it.each(['connected', 'connecting'])('reports a queued send on a %s socket with the original clear context', async (status) => {
    wsClient.connectionStatus.mockReturnValue(status);

    await expect(queueWsMessage(params, { wsClient, sendEvent })).resolves.toEqual({ success: true });

    expect(wsClient.queueMessage).toHaveBeenCalledWith(item.uid, collection.uid, 'hello', 'raw');
    expect(sendEvent).toHaveBeenCalledWith('main:ws:message-queued', item.uid, collection.uid, {
      networkContext,
      url: item.request.url,
      timestamp: expect.any(Number)
    });
  });

  it.each(['disconnected', 'disconnecting'])('does not report Network activity for a %s socket', async (status) => {
    wsClient.connectionStatus.mockReturnValue(status);

    await expect(queueWsMessage(params, { wsClient, sendEvent })).resolves.toEqual({ success: true });

    expect(wsClient.queueMessage).toHaveBeenCalledWith(item.uid, collection.uid, 'hello', 'raw');
    expect(sendEvent).not.toHaveBeenCalled();
  });

  it('queues a message without workspace context without reporting Network activity', async () => {
    await expect(queueWsMessage({ ...params, networkContext: undefined }, { wsClient, sendEvent }))
      .resolves.toEqual({ success: true });

    expect(wsClient.queueMessage).toHaveBeenCalledWith(item.uid, collection.uid, 'hello', 'raw');
    expect(sendEvent).not.toHaveBeenCalled();
  });

  it('does not queue or report an empty message', async () => {
    await expect(queueWsMessage({ ...params, selectedMessageIndex: 0 }, { wsClient, sendEvent }))
      .resolves.toEqual({ success: true });

    expect(wsClient.queueMessage).not.toHaveBeenCalled();
    expect(sendEvent).not.toHaveBeenCalled();
  });
});
