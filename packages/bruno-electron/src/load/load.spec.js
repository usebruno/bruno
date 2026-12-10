const http = require('node:http');
const { createHistogram, record, merge, percentile } = require('./histogram');
const { splitEvenly, targetVirtualUsers, validateProfile, plannedIterations } = require('./profile');
const { evaluateThresholds } = require('./thresholds');
const { createInterval, recordRequest, summarizeRequestStats } = require('./metrics');
const { createCoordinator } = require('./coordinator');

describe('load histogram', () => {
  it('computes percentiles from merged worker histograms', () => {
    const fast = createHistogram();
    const slow = createHistogram();
    for (let i = 1; i <= 900; i++) record(fast, 10);
    for (let i = 1; i <= 100; i++) record(slow, 1000);

    const merged = merge(merge(createHistogram(), fast), slow);
    expect(percentile(merged, 50)).toBeCloseTo(10, 0);
    expect(percentile(merged, 95)).toBeGreaterThan(990);
    expect(merged.count).toBe(1000);
  });
});

describe('load profiles', () => {
  it('splits users exactly across workers', () => {
    expect(splitEvenly(1000, 7)).toEqual([143, 143, 143, 143, 143, 143, 142]);
    expect(splitEvenly(5, 8).reduce((sum, share) => sum + share, 0)).toBe(5);
  });

  it('ramps between stages', () => {
    const profile = { type: 'ramp', stages: [{ durationSec: 10, target: 100 }, { durationSec: 10, target: 100 }] };
    expect(targetVirtualUsers(profile, 5)).toBe(50);
    expect(targetVirtualUsers(profile, 15)).toBe(100);
    expect(targetVirtualUsers(profile, 25)).toBe(0);
  });

  it('plans iteration counts for finite profiles', () => {
    expect(plannedIterations({ type: 'per-user-iterations', vus: 10, iterations: 10 })).toBe(100);
    expect(plannedIterations({ type: 'shared-iterations', vus: 10, iterations: 7 })).toBe(7);
    expect(plannedIterations({ type: 'fixed', vus: 10, durationSec: 5 })).toBeNull();
    expect(() => validateProfile({ type: 'per-user-iterations', vus: 2, iterations: 0 })).toThrow(/at least 1/);
  });

  it('has no fixed cap on virtual users', () => {
    expect(() => validateProfile({ type: 'fixed', vus: 5000, durationSec: 10 })).not.toThrow();
    expect(() => validateProfile({ type: 'fixed', vus: 0, durationSec: 10 })).toThrow();
  });
});

describe('thresholds', () => {
  it('passes and fails against the totals', () => {
    const results = evaluateThresholds(
      [{ metric: 'p95', op: '<', value: 200 }, { metric: 'errorRate', op: '<', value: 0.01 }],
      { latency: { p95: 150 }, errorRate: 0.05 }
    );
    expect(results.map((result) => result.passed)).toEqual([true, false]);
  });
});

describe('load metrics', () => {
  it('separates failure kinds and keeps their messages', () => {
    const interval = createInterval();
    recordRequest(interval, 'login', { status: 200, durationMs: 10, checks: { passed: 1, failed: 0 } });
    recordRequest(interval, 'login', { status: 503, statusText: 'Service Unavailable', durationMs: 12 });
    recordRequest(interval, 'login', { errorKind: 'transport', code: 'ECONNRESET', error: 'socket hang up', durationMs: 5 });
    recordRequest(interval, 'login', { errorKind: 'transport', code: 'ECONNRESET', error: 'socket hang up', durationMs: 6 });

    const summary = summarizeRequestStats(interval.requests.login, 1);
    expect(summary).toMatchObject({ count: 4, httpErrors: 1, transportErrors: 2, failed: 3 });
    expect(summary.errors).toEqual([
      { message: 'Transport: ECONNRESET socket hang up', count: 2 },
      { message: 'HTTP: 503 Service Unavailable', count: 1 }
    ]);
  });
});

describe('capacity estimate', () => {
  let server;
  let baseUrl;

  beforeAll((done) => {
    server = http.createServer((req, res) => setTimeout(() => res.end('ok'), 5));
    server.listen(0, () => {
      baseUrl = `http://127.0.0.1:${server.address().port}`;
      done();
    });
  });

  afterAll((done) => {
    server.closeAllConnections();
    server.close(done);
  });

  it('measures the cost of a user on every worker', async () => {
    const { estimateCapacity, USERS_PER_WORKER } = require('./estimate');
    const item = {
      uid: 'ping', name: 'ping', type: 'http-request', pathname: '/tmp/collection/ping.bru',
      request: { method: 'GET', url: `${baseUrl}/ping`, headers: [], params: [], body: { mode: 'none' }, auth: { mode: 'none' }, script: {}, vars: {}, assertions: [], tests: '' }
    };
    const result = await estimateCapacity({
      workerCount: 2,
      spec: {
        mode: 'scenario',
        collection: { uid: 'c1', name: 'test', pathname: '/tmp/collection', root: { request: {} }, items: [item] },
        items: [item],
        settings: { brunoConfig: {}, verifyTls: true, keepDefaultCaCertificates: true, globalClientCertificates: [], globalProxyConfig: { disabled: true }, sslSessionCaching: true, requestTimeout: 0, sendCookies: true, storeCookies: true },
        oauth2Tokens: {},
        cookies: { send: true, store: true }
      }
    });

    expect(result.workers).toBe(2);
    // Per user: 1 warm-up alone, 1 concurrent warm-up and 3 measured iterations.
    // Time-based: every user keeps running for the warm-up and the measurement.
    expect(result.requestsSent).toBeGreaterThan(2 * USERS_PER_WORKER);
    expect(result.failures).toBe(0);
    expect(result.iterationMs).toBeGreaterThan(0);
    expect(result.cpuMsPerIteration).toBeGreaterThan(0);
    expect(result.capacityIterationsPerSecond).toBeGreaterThan(0);
    expect(result.memoryLimitUsers).toBeGreaterThan(0);
  }, 30000);
});

describe('load coordinator', () => {
  const virtualUserHeaders = new Set();
  let server;
  let baseUrl;

  beforeAll((done) => {
    server = http.createServer((req, res) => {
      if (req.headers['x-vu']) virtualUserHeaders.add(req.headers['x-vu']);
      setTimeout(() => res.end('ok'), 5);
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

  const runCoordinator = (spec, workerCount) => new Promise((resolve) => {
    createCoordinator({
      spec,
      workerCount,
      send: (message) => {
        if (message.type === 'complete') resolve(message.report);
      }
    }).start();
  });

  const quickSpec = (profile) => {
    const item = {
      uid: 'ping', name: 'ping', type: 'http-request', pathname: '/tmp/collection/ping.bru',
      request: { method: 'GET', url: `${baseUrl}/ping`, headers: [], params: [], body: { mode: 'none' }, auth: { mode: 'none' }, script: {}, vars: {}, assertions: [], tests: '' }
    };
    return {
      mode: 'quick',
      collection: { uid: 'c1', name: 'test', pathname: '/tmp/collection', root: { request: {} }, items: [item] },
      items: [item],
      settings: { brunoConfig: {}, verifyTls: true, keepDefaultCaCertificates: true, globalClientCertificates: [], globalProxyConfig: { disabled: true }, sslSessionCaching: true, requestTimeout: 0, sendCookies: true, storeCookies: true },
      oauth2Tokens: {},
      cookies: { send: true, store: true },
      profile
    };
  };

  it('runs exactly N iterations per user, then stops', async () => {
    const report = await runCoordinator(quickSpec({ type: 'per-user-iterations', vus: 3, iterations: 4 }), 2);
    expect(report.totals.count).toBe(12);
    expect(report.totals.iterationsPlanned).toBe(12);
    expect(report.virtualUsers.iterationsPerUser).toEqual({ min: 4, avg: 4, max: 4 });
  }, 20000);

  it('shares a total number of iterations across users', async () => {
    const report = await runCoordinator(quickSpec({ type: 'shared-iterations', vus: 3, iterations: 7 }), 2);
    expect(report.totals.count).toBe(7);
    expect(report.totals.iterationsCompleted).toBe(7);
  }, 20000);

  it('counts every user of a burst that finishes within a second', async () => {
    const item = {
      uid: 'ping', name: 'ping', type: 'http-request', pathname: '/tmp/collection/ping.bru',
      request: { method: 'GET', url: `${baseUrl}/ping`, headers: [], params: [], body: { mode: 'none' }, auth: { mode: 'none' }, script: {}, vars: {}, assertions: [], tests: '' }
    };
    const report = await runCoordinator({
      mode: 'quick',
      collection: { uid: 'c1', name: 'test', pathname: '/tmp/collection', root: { request: {} }, items: [item] },
      items: [item],
      settings: { brunoConfig: {}, verifyTls: true, keepDefaultCaCertificates: true, globalClientCertificates: [], globalProxyConfig: { disabled: true }, sslSessionCaching: true, requestTimeout: 0, sendCookies: true, storeCookies: true },
      oauth2Tokens: {},
      cookies: { send: true, store: true },
      profile: { type: 'burst', vus: 6 }
    }, 3);

    expect(report.totals.count).toBe(6);
    expect(report.virtualUsers).toMatchObject({ configured: 6, peakActive: 6, started: 6 });
    expect(report.burst.users).toBe(6);
    expect(report.burst.startSpreadMs).toBeLessThan(200);
  }, 20000);

  it('runs a short fixed-user test across workers and reports totals', async () => {
    const item = {
      uid: 'ping',
      name: 'ping',
      type: 'http-request',
      pathname: '/tmp/collection/ping.bru',
      request: { method: 'GET', url: `${baseUrl}/ping`, headers: [{ name: 'x-vu', value: '{{__vu}}', enabled: true }], params: [], body: { mode: 'none' }, auth: { mode: 'none' }, script: {}, vars: {}, assertions: [], tests: '' }
    };
    const spec = {
      mode: 'quick',
      collection: { uid: 'c1', name: 'test', pathname: '/tmp/collection', root: { request: {} }, items: [item] },
      items: [item],
      envVars: {},
      runtimeVariables: {},
      processEnvVars: {},
      settings: { brunoConfig: {}, verifyTls: true, keepDefaultCaCertificates: true, globalClientCertificates: [], globalProxyConfig: { disabled: true }, sslSessionCaching: true, requestTimeout: 0, sendCookies: true, storeCookies: true },
      oauth2Tokens: {},
      cookies: { send: true, store: true },
      profile: { type: 'fixed', vus: 4, durationSec: 2 },
      gracefulStopSec: 2,
      thresholds: [{ metric: 'errorRate', op: '<', value: 0.01 }]
    };

    const report = await new Promise((resolve) => {
      const coordinator = createCoordinator({
        spec,
        workerCount: 2,
        send: (message) => {
          if (message.type === 'complete') resolve(message.report);
        }
      });
      coordinator.start();
    });

    expect(report.workers).toEqual({ count: 2, crashed: 0 });
    expect(report.totals.count).toBeGreaterThan(50);
    expect(report.totals.failed).toBe(0);
    expect(report.byRequest[0].statuses).toEqual({ 200: report.totals.count });
    expect(report.thresholds[0].passed).toBe(true);
    expect(report.virtualUsers).toMatchObject({ configured: 4, peakActive: 4, started: 4 });
    expect(report.virtualUsers.iterationsPerUser.min).toBeGreaterThan(0);
    expect(report.throughputCheck.ratio).toBeGreaterThan(0.8);
    expect([...virtualUserHeaders].sort()).toEqual(['1', '2', '3', '4']);
  }, 20000);
});

describe('run order, setup and teardown', () => {
  const calls = [];
  let server;
  let baseUrl;

  beforeAll((done) => {
    server = http.createServer((req, res) => {
      calls.push({ path: req.url, auth: req.headers.authorization || null });
      if (req.url === '/login') {
        res.setHeader('content-type', 'application/json');
        return res.end(JSON.stringify({ token: 'abc' }));
      }
      if (req.url === '/broken') {
        res.statusCode = 500;
        return res.end('nope');
      }
      res.end('ok');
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

  beforeEach(() => {
    calls.length = 0;
  });

  const makeItem = (name, path, extra = {}) => ({
    uid: name, name, type: 'http-request', pathname: `/tmp/collection/${name}.bru`,
    request: {
      method: 'GET', url: `${baseUrl}${path}`, headers: [], params: [], body: { mode: 'none' }, auth: { mode: 'none' },
      script: {}, vars: {}, assertions: [], tests: '', ...extra
    }
  });

  const runCoordinator = (spec, workerCount) => new Promise((resolve) => {
    createCoordinator({
      spec,
      workerCount,
      send: (message) => {
        if (message.type === 'complete') resolve(message.report);
      }
    }).start();
  });

  const specWith = ({ mode = 'quick', items, setupItems = [], teardownItems = [], setupScope = 'test', profile }) => ({
    mode,
    collection: { uid: 'c1', name: 'test', pathname: '/tmp/collection', root: { request: {} }, items: [...setupItems, ...items, ...teardownItems] },
    items,
    setupItems,
    teardownItems,
    setupScope,
    settings: { brunoConfig: {}, verifyTls: true, keepDefaultCaCertificates: true, globalClientCertificates: [], globalProxyConfig: { disabled: true }, sslSessionCaching: true, requestTimeout: 0, sendCookies: true, storeCookies: true },
    oauth2Tokens: {},
    cookies: { send: true, store: true },
    profile
  });

  it('sends every selected request in the chosen order in Quick mode', async () => {
    const report = await runCoordinator(specWith({
      items: [makeItem('second', '/b'), makeItem('first', '/a')],
      profile: { type: 'per-user-iterations', vus: 1, iterations: 2 }
    }), 1);
    expect(calls.map((call) => call.path)).toEqual(['/b', '/a', '/b', '/a']);
    expect(report.totals.count).toBe(4);
  }, 20000);

  it('keeps requests with the same name as separate rows, in run order, with their method', async () => {
    const first = makeItem('first-uid', '/a');
    const second = makeItem('second-uid', '/b');
    first.name = 'New Request';
    second.name = 'New Request';
    const report = await runCoordinator(specWith({
      items: [first, second],
      profile: { type: 'per-user-iterations', vus: 1, iterations: 2 }
    }), 1);
    expect(report.byRequest.map((row) => [row.name, row.method, row.count])).toEqual([['New Request', 'GET', 2], ['New Request (2)', 'GET', 2]]);
  }, 20000);

  it('sends a set number of requests per second, adding senders that log in once each', async () => {
    const login = makeItem('login', '/login');
    const logout = makeItem('logout', '/logout');
    const report = await runCoordinator(specWith({
      items: [makeItem('a', '/a'), makeItem('b', '/b')],
      setupItems: [login],
      teardownItems: [logout],
      setupScope: 'user',
      profile: { type: 'arrival-rate', stages: [{ durationSec: 0, target: 40 }, { durationSec: 2, target: 40 }], maxVUs: 50 }
    }), 2);
    // 40 requests/s of a 2-request flow = 20 runs/s for 2 s = 40 runs, 80 requests.
    expect(report.totals.count).toBeGreaterThanOrEqual(76);
    expect(report.totals.count).toBeLessThanOrEqual(84);
    expect(report.totals.droppedStarts).toBe(0);
    expect(report.requested).toEqual({ virtualUsers: 50, requestsPerSecond: 40 });
    const logins = calls.filter((call) => call.path === '/login').length;
    expect(report.senders.created).toBe(logins);
    expect(calls.filter((call) => call.path === '/logout').length).toBe(logins);
    expect(logins).toBeLessThan(20);
  }, 20000);

  it('splits users across groups by share, each running its own flow and setup', async () => {
    const browse = makeItem('browse', '/a');
    const pay = makeItem('pay', '/b');
    const login = makeItem('login', '/login');
    const seed = makeItem('seed', '/seed');
    const spec = specWith({ items: [browse, pay], profile: { type: 'per-user-iterations', vus: 6, iterations: 1 } });
    spec.groups = [
      { id: 'g1', name: 'Browsers', share: 67, items: [browse], setupItems: [seed], teardownItems: [], setupScope: 'test' },
      { id: 'g2', name: 'Buyers', share: 33, items: [pay], setupItems: [login], teardownItems: [], setupScope: 'user' }
    ];
    const report = await runCoordinator(spec, 2);
    expect(calls.filter((call) => call.path === '/a')).toHaveLength(4);
    expect(calls.filter((call) => call.path === '/b')).toHaveLength(2);
    expect(calls.filter((call) => call.path === '/seed')).toHaveLength(1); // once per test, Browsers only
    expect(calls.filter((call) => call.path === '/login')).toHaveLength(2); // once per Buyer
    expect(report.byRequest.map((row) => [row.name, row.group, row.count])).toEqual([['Browsers · browse', 'Browsers', 4], ['Buyers · pay', 'Buyers', 2]]);
    expect(report.groups.map((group) => [group.name, group.usersStarted])).toEqual([['Browsers', 4], ['Buyers', 2]]);
    expect(report.setupTeardown.groups.map((entry) => [entry.name, entry.scope])).toEqual([['Browsers', 'test'], ['Buyers', 'user']]);
    expect(report.setupTeardown.groups[1].setup).toMatchObject({ runs: 2, failures: 0 });
  }, 30000);

  it('keeps group sizes in proportion while users ramp up', () => {
    const { assignmentCycle, groupForUser } = require('./groups');
    const cycle = assignmentCycle([{ share: 70 }, { share: 30 }]);
    const firstTen = Array.from({ length: 10 }, (_, index) => groupForUser(cycle, index + 1));
    expect(firstTen.filter((group) => group === 1)).toHaveLength(3);
    // Already mixed in the first few users, not 70 browsers first.
    expect(firstTen.slice(0, 4)).toContain(1);
  });

  it('runs once-per-test setup first, passes its variables on, and tears down once', async () => {
    const login = makeItem('login', '/login', { vars: { res: [{ uid: 'v1', name: 'token', value: 'res.body.token', enabled: true }] } });
    const work = makeItem('work', '/work', { headers: [{ uid: 'h1', name: 'Authorization', value: 'Bearer {{token}}', enabled: true }] });
    const report = await runCoordinator(specWith({
      items: [work],
      setupItems: [login],
      teardownItems: [makeItem('logout', '/logout')],
      profile: { type: 'per-user-iterations', vus: 3, iterations: 2 }
    }), 2);
    expect(calls[0].path).toBe('/login');
    expect(calls.at(-1).path).toBe('/logout');
    expect(calls.filter((call) => call.path === '/login')).toHaveLength(1);
    expect(calls.filter((call) => call.path === '/logout')).toHaveLength(1);
    expect(calls.filter((call) => call.path === '/work').every((call) => call.auth === 'Bearer abc')).toBe(true);
    // Setup and teardown aren't counted as load.
    expect(report.totals.count).toBe(6);
    expect(report.setupTeardown.setup.failed).toBe(false);
    expect(report.setupTeardown.teardown.results).toHaveLength(1);
  }, 30000);

  it('runs per-user setup and teardown once for each virtual user', async () => {
    const report = await runCoordinator(specWith({
      items: [makeItem('work', '/work')],
      setupItems: [makeItem('login', '/login')],
      teardownItems: [makeItem('logout', '/logout')],
      setupScope: 'user',
      profile: { type: 'per-user-iterations', vus: 4, iterations: 2 }
    }), 2);
    expect(calls.filter((call) => call.path === '/login')).toHaveLength(4);
    expect(calls.filter((call) => call.path === '/logout')).toHaveLength(4);
    expect(report.totals.count).toBe(8);
    expect(report.setupTeardown.setup).toMatchObject({ runs: 4, failures: 0 });
    expect(report.setupTeardown.teardown).toMatchObject({ runs: 4, failures: 0 });
  }, 30000);

  it('skips the test when once-per-test setup fails, but still tears down', async () => {
    const report = await runCoordinator(specWith({
      items: [makeItem('work', '/work')],
      setupItems: [makeItem('broken', '/broken')],
      teardownItems: [makeItem('logout', '/logout')],
      profile: { type: 'per-user-iterations', vus: 2, iterations: 2 }
    }), 1);
    expect(calls.map((call) => call.path)).toEqual(['/broken', '/logout']);
    expect(report.setupTeardown.skippedTest).toBe(true);
    expect(report.setupTeardown.setup.results[0]).toMatchObject({ ok: false, status: 500 });
    expect(report.totals.count).toBe(0);
  }, 30000);
});

describe('iteration data', () => {
  const { parseCsv, parseDataText } = require('./data-file');

  it('parses CSV with quotes, embedded commas and newlines', () => {
    const { columns, rows } = parseCsv('email,note\r\na@x.io,"hello, ""world"""\nb@x.io,"two\nlines"\n');
    expect(columns).toEqual(['email', 'note']);
    expect(rows).toEqual([{ email: 'a@x.io', note: 'hello, "world"' }, { email: 'b@x.io', note: 'two\nlines' }]);
  });

  it('rejects rows with the wrong number of values and non-array JSON', () => {
    expect(() => parseCsv('a,b\n1\n')).toThrow(/Row 2/);
    expect(() => parseDataText('{"a":1}', '.json')).toThrow(/array of objects/);
    expect(parseDataText('[{"id":1,"tags":["x"]}]', '.json').rows).toEqual([{ id: 1, tags: '["x"]' }]);
  });

  const seen = [];
  let server;
  let baseUrl;
  beforeAll((done) => {
    server = http.createServer((req, res) => {
      seen.push(req.headers['x-email']);
      res.end('ok');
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
  beforeEach(() => {
    seen.length = 0;
  });

  const run = (mode, profile, workerCount = 1) => new Promise((resolve) => {
    const item = {
      uid: 'who', name: 'who', type: 'http-request', pathname: '/tmp/collection/who.bru',
      request: { method: 'GET', url: `${baseUrl}/who`, headers: [{ uid: 'h', name: 'x-email', value: '{{email}}', enabled: true }], params: [], body: { mode: 'none' }, auth: { mode: 'none' }, script: {}, vars: {}, assertions: [], tests: '' }
    };
    createCoordinator({
      workerCount,
      spec: {
        mode: 'scenario',
        collection: { uid: 'c1', name: 'test', pathname: '/tmp/collection', root: { request: {} }, items: [item] },
        items: [item],
        data: { name: 'users.csv', columns: ['email'], rows: [{ email: 'a@x.io' }, { email: 'b@x.io' }, { email: 'c@x.io' }], mode },
        settings: { brunoConfig: {}, verifyTls: true, keepDefaultCaCertificates: true, globalClientCertificates: [], globalProxyConfig: { disabled: true }, sslSessionCaching: true, requestTimeout: 0, sendCookies: true, storeCookies: true },
        oauth2Tokens: {},
        cookies: { send: true, store: true },
        profile
      },
      send: (message) => {
        if (message.type === 'complete') resolve(message.report);
      }
    }).start();
  });

  it('gives each user its own row in "user" mode', async () => {
    const report = await run('user', { type: 'per-user-iterations', vus: 4, iterations: 2 }, 2);
    expect(seen.filter((email) => email === 'a@x.io')).toHaveLength(4); // users 1 and 4 (wraps round)
    expect(seen.filter((email) => email === 'b@x.io')).toHaveLength(2);
    expect(seen.filter((email) => email === 'c@x.io')).toHaveLength(2);
    expect(report.data).toMatchObject({ name: 'users.csv', rows: 3, mode: 'user' });
  }, 30000);

  it('takes the next row on every run in "sequential" mode', async () => {
    await run('sequential', { type: 'per-user-iterations', vus: 1, iterations: 4 });
    expect(seen).toEqual(['a@x.io', 'b@x.io', 'c@x.io', 'a@x.io']);
  }, 30000);
});
