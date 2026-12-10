const http = require('node:http');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { createEngine } = require('./index');
const { createExecutionContext } = require('./context');
const { createSnapshotSettingsProvider, createSnapshotOAuth2Provider } = require('./snapshot-adapters');

const settings = createSnapshotSettingsProvider({
  brunoConfig: {},
  verifyTls: true,
  keepDefaultCaCertificates: true,
  globalClientCertificates: [],
  globalProxyConfig: { disabled: true },
  systemProxy: null,
  sslSessionCaching: true,
  requestTimeout: 0,
  sendCookies: true,
  storeCookies: true,
  appVersion: 'test'
});

const makeItem = (name, url, { req = '', res = '', tests = '', assertions = [] } = {}) => ({
  uid: name,
  name,
  type: 'http-request',
  pathname: `/tmp/collection/${name}.bru`,
  request: {
    method: 'GET',
    url,
    headers: [{ name: 'x-user', value: '{{user}}', enabled: true }],
    params: [],
    body: { mode: 'none' },
    auth: { mode: 'none' },
    script: { req, res },
    vars: { req: [], res: [] },
    assertions,
    tests
  }
});

describe('request engine', () => {
  let server;
  let baseUrl;

  beforeAll((done) => {
    server = http.createServer((req, res) => {
      res.setHeader('content-type', 'application/json');
      if (req.url.startsWith('/login')) {
        res.setHeader('Set-Cookie', `sid=${req.headers['x-user']}; Path=/`);
        return res.end(JSON.stringify({ token: `token-${req.headers['x-user']}` }));
      }
      res.end(JSON.stringify({ cookie: req.headers.cookie || null, authorization: req.headers.authorization || null }));
    });
    server.listen(0, () => {
      baseUrl = `http://127.0.0.1:${server.address().port}`;
      done();
    });
  });

  afterAll((done) => {
    server.closeAllConnections();
    server.close(done);
  });

  it('loads without Electron or the app stores', () => {
    const blockElectron = `
      const Module = require('module');
      const load = Module._load;
      Module._load = function (request, parent, isMain) {
        if (/^electron(-store)?$/.test(request) || /[\\\\/]store[\\\\/]/.test(request)) {
          throw new Error('blocked ' + request);
        }
        return load.apply(this, arguments);
      };
      require(${JSON.stringify(path.join(__dirname, 'index.js'))});
      require(${JSON.stringify(path.join(__dirname, 'context.js'))});
      require(${JSON.stringify(path.join(__dirname, '../load/coordinator.js'))});
    `;
    expect(() => execFileSync(process.execPath, ['-e', blockElectron], { stdio: 'pipe' })).not.toThrow();
  });

  it('runs scripts, assertions and tests, and keeps state separate per execution context', async () => {
    const engine = createEngine({ settings, events: { emit: () => {} }, oauth2: createSnapshotOAuth2Provider({}) });
    const login = makeItem('login', `${baseUrl}/login`, {
      res: 'bru.setVar(\'token\', res.getBody().token);',
      tests: 'test(\'status\', () => expect(res.getStatus()).to.equal(200));'
    });
    const me = makeItem('me', `${baseUrl}/me`, {
      req: 'req.setHeader(\'authorization\', \'Bearer \' + bru.getVar(\'token\'));',
      assertions: [{ name: 'res.status', value: 'eq 200', enabled: true }]
    });
    const collection = { uid: 'c1', name: 'test', pathname: '/tmp/collection', root: { request: {} }, items: [login, me] };

    const runFlow = async (user) => {
      const context = createExecutionContext({ collection, envVars: { user } });
      const first = await engine.runRequest({ item: login, context });
      const second = await engine.runRequest({ item: me, context });
      return { first, second, context };
    };

    const [alice, bob] = await Promise.all([runFlow('alice'), runFlow('bob')]);

    expect(alice.first.checks).toEqual({ passed: 1, failed: 0 });
    expect(alice.second.checks).toEqual({ passed: 1, failed: 0 });
    expect(alice.second.response.data).toEqual({ cookie: 'sid=alice', authorization: 'Bearer token-alice' });
    expect(bob.second.response.data).toEqual({ cookie: 'sid=bob', authorization: 'Bearer token-bob' });
    expect(alice.context.runtimeVariables.token).toBe('token-alice');
    expect(bob.context.runtimeVariables.token).toBe('token-bob');
    expect(collection.items[0].request.url).toBe(`${baseUrl}/login`);
  });

  it('reports a transport error without throwing', async () => {
    const engine = createEngine({ settings, events: { emit: () => {} }, oauth2: createSnapshotOAuth2Provider({}) });
    const item = makeItem('down', 'http://127.0.0.1:1/unreachable');
    const context = createExecutionContext({ collection: { uid: 'c2', name: 'test', pathname: '/tmp/collection', root: { request: {} }, items: [item] } });
    const result = await engine.runRequest({ item, context });
    expect(result.errorKind).toBe('transport');
  });
});
