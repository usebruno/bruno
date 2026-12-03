const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const mockUserDataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'bruno-userdata-'));

jest.mock('electron', () => ({
  ipcMain: { handle: jest.fn(), on: jest.fn() },
  app: {
    on: jest.fn(),
    getPath: jest.fn(() => mockUserDataPath),
    getVersion: jest.fn(() => '1.0.0')
  }
}));
jest.mock('../../../src/services/request-history', () => ({
  storeRequestHistory: jest.fn()
}));

const { ipcMain } = require('electron');
const registerAllNetworkIpc = require('../../../src/ipc/network');
const { storeRequestHistory } = require('../../../src/services/request-history');
const { cookiesStore } = require('../../../src/store/cookies');

const eventBody = 'data: first and last event\n\n';
const collection = {
  uid: 'collection',
  pathname: mockUserDataPath,
  draft: { brunoConfig: { proxy: { disabled: true } } }
};

describe('send-http-request: request history', () => {
  const send = jest.fn();
  let server;
  let baseUrl;
  let sendHttpRequest;

  beforeAll(async () => {
    registerAllNetworkIpc({ webContents: { send } });
    sendHttpRequest = ipcMain.handle.mock.calls.find(([channel]) => channel === 'send-http-request')[1];
    server = http.createServer((req, res) => {
      if (req.url === '/events') {
        res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8' });
        res.end(eventBody);
      } else {
        res.writeHead(204);
        res.end();
      }
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  beforeEach(() => {
    send.mockReset();
    storeRequestHistory.mockReset();
  });

  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
    cookiesStore.saveCookieJar(true);
    fs.rmSync(mockUserDataPath, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  });

  const sendRequest = (pathname) => {
    const item = {
      uid: 'request',
      pathname: path.join(collection.pathname, 'request.bru'),
      request: {
        url: `${baseUrl}${pathname}`,
        method: 'GET',
        auth: { mode: 'none' },
        body: { mode: 'none' }
      }
    };
    return sendHttpRequest({ sender: { id: 1 } }, item, collection, undefined, {}, { recordHistory: true });
  };

  it('initializes a finite SSE response before its events without storing history', async () => {
    const { promise: streamClosed, resolve: resolveStreamClosed } = Promise.withResolvers();
    const events = [];
    send.mockImplementation((channel, payload) => {
      if (channel === 'main:http-stream-new-data') {
        events.push(payload.data.data);
      } else if (channel === 'main:http-stream-end') {
        events.push('closed');
        resolveStreamClosed();
      }
    });
    // A history write, if started, would take longer than this stream.
    storeRequestHistory.mockReturnValue(streamClosed.then(() => 'stored'));

    const response = await sendRequest('/events');
    events.push('initialized');
    expect(response).toMatchObject({ status: 200, stream: { running: true }, dataBuffer: '' });
    await streamClosed;

    expect({ events, historyId: response.historyId }).toEqual({
      events: ['initialized', eventBody, 'closed'],
      historyId: undefined
    });
    expect(storeRequestHistory).not.toHaveBeenCalled();
  });

  it('stores a completed non-streaming response with an empty body', async () => {
    storeRequestHistory.mockResolvedValue('stored');

    const response = await sendRequest('/no-content');

    expect(response).toMatchObject({ status: 204, stream: null, dataBuffer: '', historyId: 'stored' });
    expect(storeRequestHistory).toHaveBeenCalledTimes(1);
  });
});
