jest.mock('../../services/request-logs', () => ({
  requestLogs: { open: jest.fn(), storeRequest: jest.fn(), storeResponse: jest.fn() }
}));
jest.mock('../sqlite', () => ({ notifyIfStored: jest.fn() }));

const EVENT_DATA = { collectionUid: 'col-1', itemUid: 'item-1' };

const REQUEST_SENT = { method: 'GET', url: 'https://example.com/userinfo', headers: {} };

const RESPONSE_RECEIVED = {
  status: 200,
  statusText: 'OK',
  headers: { 'content-type': 'application/json' },
  data: { ok: true },
  dataBuffer: Buffer.from('{"ok":true}').toString('base64'),
  size: 11,
  duration: 34
};

describe('runner-log', () => {
  let requestLogs;
  let mainWindow;
  let error;
  let emitters;

  const lastEvent = () => mainWindow.webContents.send.mock.calls.at(-1)[1];

  const sendRequest = () =>
    emitters.sendRunnerRequestSent({ requestUid: 'run-1', itemType: 'http-request', requestSent: REQUEST_SENT, eventData: EVENT_DATA, workspaceUid: 'ws-1' });

  const sendResponse = (extra = {}) =>
    emitters.sendRunnerResponseReceived({ requestUid: 'run-1', responseReceived: RESPONSE_RECEIVED, eventData: EVENT_DATA, ...extra });

  beforeEach(() => {
    jest.resetModules();
    ({ requestLogs } = require('../../services/request-logs'));
    requestLogs.open.mockReturnValue(true);
    requestLogs.storeRequest.mockResolvedValue(true);
    requestLogs.storeResponse.mockResolvedValue(true);
    mainWindow = { webContents: { send: jest.fn() } };
    emitters = require('./runner-log').createRunnerLogEmitters(mainWindow);
    error = jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    error.mockRestore();
  });

  describe('when the request log is stored', () => {
    it('opens a runner log for the workspace and keeps the request out of the event', async () => {
      await sendRequest();

      expect(requestLogs.open).toHaveBeenCalledWith(expect.objectContaining({
        requestUid: 'run-1',
        itemType: 'http-request',
        views: ['runner', 'history'],
        workspaceUid: 'ws-1',
        collectionUid: 'col-1',
        itemUid: 'item-1'
      }));
      expect(requestLogs.storeRequest).toHaveBeenCalledWith('run-1', REQUEST_SENT);
      expect(lastEvent()).toEqual({ type: 'request-sent', ...EVENT_DATA });
    });

    it('records the iteration the request ran in', async () => {
      await emitters.sendRunnerRequestSent({
        requestUid: 'run-1',
        itemType: 'http-request',
        requestSent: REQUEST_SENT,
        eventData: { ...EVENT_DATA, iterationIndex: 2 },
        workspaceUid: 'ws-1'
      });

      expect(requestLogs.open).toHaveBeenCalledWith(expect.objectContaining({ iterationIndex: 2 }));
    });

    it('passes the item name and path to the history', async () => {
      await emitters.sendRunnerRequestSent({
        requestUid: 'run-1',
        itemType: 'http-request',
        itemName: 'Get user',
        itemPath: ['Users API', 'users'],
        requestSent: REQUEST_SENT,
        eventData: EVENT_DATA,
        workspaceUid: 'ws-1'
      });

      expect(requestLogs.open).toHaveBeenCalledWith(expect.objectContaining({ itemName: 'Get user', itemPath: ['Users API', 'users'] }));
    });

    it('passes on whether json parsing was disabled', async () => {
      await sendResponse({ disableParsingResponseJson: true });

      expect(requestLogs.storeResponse).toHaveBeenCalledWith('run-1', RESPONSE_RECEIVED, { disableParsingResponseJson: true });
    });

    it('reduces the response on the event to what the runner list renders', async () => {
      await sendResponse();

      expect(lastEvent().responseReceived).toEqual({ status: 200, statusText: 'OK' });
    });
  });

  describe('when the request log is not stored', () => {
    it('carries the full request payload when the log was already open', async () => {
      requestLogs.open.mockReturnValue(false);

      await sendRequest();

      expect(requestLogs.storeRequest).not.toHaveBeenCalled();
      expect(lastEvent().requestSent).toEqual(REQUEST_SENT);
    });

    it('carries the full request payload when opening the log fails', async () => {
      requestLogs.open.mockImplementation(() => {
        throw new Error('The database is unavailable, cannot run a transaction');
      });

      await sendRequest();

      expect(lastEvent().requestSent).toEqual(REQUEST_SENT);
      expect(error).toHaveBeenCalled();
    });

    it('carries the full request payload when its parts are not stored', async () => {
      requestLogs.storeRequest.mockResolvedValue(false);

      await sendRequest();

      expect(lastEvent().requestSent).toEqual(REQUEST_SENT);
    });

    it('carries the full response payload', async () => {
      requestLogs.storeResponse.mockResolvedValue(false);

      await sendResponse();

      expect(lastEvent().responseReceived).toEqual(RESPONSE_RECEIVED);
    });
  });

  it('keeps the error alongside the response payload', async () => {
    await sendResponse({ error: 'socket hang up' });

    expect(lastEvent()).toMatchObject({
      type: 'response-received',
      error: 'socket hang up',
      responseReceived: { status: 200, statusText: 'OK' }
    });
  });

  it('notifies the renderer of each part it stores, naming the request', async () => {
    const { notifyIfStored } = require('../sqlite');
    requestLogs.storeResponse.mockResolvedValue(false);

    await sendRequest();
    await sendResponse();

    expect(notifyIfStored.mock.calls).toEqual([
      [mainWindow, true, { requestUid: 'run-1' }],
      [mainWindow, false, { requestUid: 'run-1' }]
    ]);
  });
});
