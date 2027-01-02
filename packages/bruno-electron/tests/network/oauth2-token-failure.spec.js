const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const mockHandlers = {};

jest.mock('electron', () => ({
  ipcMain: {
    handle: jest.fn((channel, handler) => {
      mockHandlers[channel] = handler;
    }),
    on: jest.fn()
  },
  app: { on: jest.fn(), getVersion: jest.fn(() => '0.0.0'), getPath: jest.fn(() => require('os').tmpdir()) },
  BrowserWindow: { getAllWindows: jest.fn(() => []) }
}));

jest.mock('electron-store', () => {
  return jest.fn().mockImplementation((opts = {}) => {
    const data = { ...(opts.defaults || {}) };
    return {
      get: (key, fallback) => (key in data ? data[key] : fallback),
      set: (key, value) => {
        data[key] = value;
      }
    };
  });
});

jest.mock('../../src/services/request-logs', () => ({
  requestLogs: { open: jest.fn(), storeRequest: jest.fn(), storeResponse: jest.fn(), storeResults: jest.fn() }
}));

const registerNetworkIpc = require('../../src/ipc/network/index');

const collectionPathname = fs.mkdtempSync(path.join(os.tmpdir(), 'oauth2-token-failure-'));

let server;
let baseUrl;

// The token endpoint rejects every client except `valid-client`; everything else is the API being called
beforeAll(async () => {
  // bru.runRequest() reads the collection format from disk
  fs.writeFileSync(path.join(collectionPathname, 'bruno.json'), '{}');
  server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      const isTokenCall = req.url === '/token';
      const isValidClient = Buffer.concat(chunks).toString().includes('client_id=valid-client');
      res.writeHead(isTokenCall && !isValidClient ? 401 : 200, { 'content-type': 'application/json' });
      if (!isTokenCall) return res.end('{"ok":true}');
      res.end(isValidClient ? '{"access_token":"a-token"}' : '{"error":"invalid_client"}');
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

afterAll(async () => {
  fs.rmSync(collectionPathname, { recursive: true, force: true });
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

const oauth2 = (clientId) => ({
  mode: 'oauth2',
  oauth2: {
    grantType: 'client_credentials',
    accessTokenUrl: `${baseUrl}/token`,
    refreshTokenUrl: '',
    clientId,
    clientSecret: 'secret',
    scope: '',
    credentialsPlacement: 'body',
    credentialsId: 'credentials',
    tokenPlacement: 'header',
    tokenHeaderPrefix: 'Bearer',
    tokenQueryKey: 'access_token',
    tokenSource: 'access_token',
    autoFetchToken: true,
    autoRefreshToken: false
  }
});

const makeRequest = (auth, overrides = {}) => ({
  uid: 'req-1',
  name: 'Get resource',
  filename: 'get-resource.bru',
  pathname: path.join(collectionPathname, 'get-resource.bru'),
  seq: 1,
  type: 'http-request',
  request: {
    method: 'GET',
    url: `${baseUrl}/resource`,
    headers: [],
    params: [],
    body: { mode: 'none' },
    auth,
    script: {}
  },
  ...overrides
});

const makeCollection = (uid, items) => ({
  uid,
  pathname: collectionPathname,
  brunoConfig: { scripts: {} },
  root: {},
  items
});

const registerWithWindow = () => {
  const mainWindow = { webContents: { send: jest.fn() } };
  registerNetworkIpc(mainWindow);
  return (channel) => mainWindow.webContents.send.mock.calls.filter(([name]) => name === channel).map(([, payload]) => payload);
};

const sendRequest = async (item, collection) => {
  const sentOn = registerWithWindow();
  const response = await mockHandlers['send-http-request']({}, item, collection, { name: 'Test', variables: [] }, {}, 'workspace-uid');
  return { response, sentOn };
};

const runCollection = async (collection, tags) => {
  const sentOn = registerWithWindow();
  await mockHandlers['renderer:run-collection-folder']({}, null, collection, { name: 'Test', variables: [] }, {}, false, 0, tags, undefined, 'workspace-uid');
  return { sentOn };
};

const rejectedTokenCall = () => ({
  data: [
    expect.objectContaining({
      request: expect.objectContaining({ url: `${baseUrl}/token` }),
      response: expect.objectContaining({ status: 401 })
    })
  ]
});

describe('OAuth2 token calls that fail', () => {
  it('are sent to the timeline of the request that made them', async () => {
    const item = makeRequest(oauth2('wrong-client'), { requestUid: 'run-1' });
    const { response, sentOn } = await sendRequest(item, makeCollection('single', [item]));

    expect(sentOn('main:oauth2-authorization-failed')).toEqual([
      expect.objectContaining({ collectionUid: 'single', itemUid: 'req-1', requestUid: 'run-1', debugInfo: rejectedTokenCall() })
    ]);
    // There is no token to cache, and the request itself is still sent
    expect(sentOn('main:credentials-update')).toEqual([]);
    expect(response.status).toBe(200);
  });

  it('are sent to the folder the auth is inherited from', async () => {
    const item = makeRequest({ mode: 'inherit' }, { pathname: path.join(collectionPathname, 'folder', 'get-resource.bru') });
    const folder = {
      uid: 'folder-1',
      name: 'folder',
      type: 'folder',
      pathname: path.join(collectionPathname, 'folder'),
      root: { request: { auth: oauth2('wrong-client') } },
      items: [item]
    };
    const { sentOn } = await sendRequest(item, makeCollection('inherited', [folder]));

    expect(sentOn('main:oauth2-authorization-failed')).toEqual([
      expect.objectContaining({ folderUid: 'folder-1', debugInfo: rejectedTokenCall() })
    ]);
  });

  it('are sent to the runner item, not the request timeline, during a collection run', async () => {
    const { sentOn } = await runCollection(makeCollection('runner', [makeRequest(oauth2('wrong-client'))]));

    expect(sentOn('main:run-folder-event').filter((event) => event.type === 'oauth2-debug')).toEqual([
      expect.objectContaining({ itemUid: 'req-1', debugInfo: rejectedTokenCall() })
    ]);
    expect(sentOn('main:oauth2-authorization-failed')).toEqual([]);
    expect(sentOn('main:credentials-update')).toEqual([]);
  });

  it('are sent to the outer runner item when a script makes the request with bru.runRequest()', async () => {
    const outer = makeRequest({ mode: 'none' }, { uid: 'outer', name: 'Outer', filename: 'outer.bru', pathname: path.join(collectionPathname, 'outer.bru') });
    outer.request.script = { req: `await bru.runRequest('get-resource');` };
    // Tagged so that the run only includes the outer request
    outer.tags = ['run'];
    const collection = makeCollection('nested', [outer, makeRequest(oauth2('wrong-client'))]);

    const { sentOn } = await runCollection(collection, { include: ['run'], exclude: [] });

    expect(sentOn('main:run-folder-event').filter((event) => event.type === 'oauth2-debug')).toEqual([
      expect.objectContaining({ itemUid: 'outer', debugInfo: rejectedTokenCall() })
    ]);
    expect(sentOn('main:oauth2-authorization-failed')).toEqual([]);
  });
});

describe('OAuth2 token calls that succeed', () => {
  it('update the credentials and are not reported as failed', async () => {
    const item = makeRequest(oauth2('valid-client'));
    const { sentOn } = await sendRequest(item, makeCollection('success', [item]));

    expect(sentOn('main:credentials-update')).toEqual([
      expect.objectContaining({ itemUid: 'req-1', credentials: { access_token: 'a-token' } })
    ]);
    expect(sentOn('main:oauth2-authorization-failed')).toEqual([]);
  });
});
