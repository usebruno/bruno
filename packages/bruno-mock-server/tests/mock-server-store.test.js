const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  appendMockResponses,
  cloneMockServerResponses,
  createEmptyMockResponse,
  deleteMockResponse,
  deleteMockServer,
  getMockServerFromFile,
  getMockServerUid,
  invalidateMockServerFile,
  listMockResponses,
  listMockServers,
  saveMockResponse,
  saveMockServer,
  setMockServerResponses
} = require('../src/mock-server-store');
const { matchesRules } = require('../src/mock-rule-matcher');
const { generateUidBasedOnHash } = require('@usebruno/common').utils;

describe('mock-server-store', () => {
  let workspacePath;

  const createServer = (overrides = {}) => saveMockServer(workspacePath, {
    name: 'Dog API Mock',
    port: 4001,
    sourceType: 'manual',
    globalDelay: 0,
    workspaceUid: 'workspace-1',
    ...overrides
  });

  beforeEach(() => {
    workspacePath = fs.mkdtempSync(path.join(os.tmpdir(), 'bruno-mock-store-'));
  });

  afterEach(() => {
    fs.rmSync(workspacePath, { recursive: true, force: true });
  });

  describe('mock server files', () => {
    it('creates one yml file per mock server named after the server', () => {
      createServer({ name: 'Dog API Mock' });
      createServer({ name: 'Cat API Mock', port: 4002 });

      const files = fs.readdirSync(path.join(workspacePath, 'mocks')).sort();
      expect(files).toEqual(['Cat API Mock.yml', 'Dog API Mock.yml']);
    });

    it('writes an opencollection-style file without uids', () => {
      const instance = createServer({
        name: 'Dog API Mock',
        sourceType: 'spec',
        specPath: '/specs/dogs.yml',
        globalDelay: 250
      });

      const content = fs.readFileSync(instance.pathname, 'utf8');
      expect(content).toBe([
        'mockserver: 2.0.0',
        '',
        'info:',
        '  name: Dog API Mock',
        '  type: mock',
        'config:',
        '  port: 4001',
        '  delay: 250',
        '  source:',
        '    type: openapi',
        '    path: /specs/dogs.yml',
        ''
      ].join('\n'));
    });

    it('derives the server uid from the file path, stable across reads', () => {
      const instance = createServer();
      expect(instance.uid).toBe(getMockServerUid(instance.pathname));

      invalidateMockServerFile(instance.pathname);
      const listed = listMockServers(workspacePath, 'workspace-1');
      expect(listed).toHaveLength(1);
      expect(listed[0].uid).toBe(instance.uid);
    });

    it('hydrates a collection-sourced server with a derived collectionUid', () => {
      const collectionPath = path.resolve('/Users/x/collections/dog-api');
      const instance = createServer({
        sourceType: 'collection',
        collectionPathname: collectionPath
      });

      expect(instance.sourceType).toBe('collection');
      expect(instance.collectionPathname).toBe(collectionPath);
      expect(instance.collectionUid).toBeTruthy();
      expect(instance.specPath).toBeNull();
    });

    it('stores a workspace collection path relative to the workspace so it resolves on another machine', () => {
      const instance = createServer({
        sourceType: 'collection',
        collectionPathname: path.join(workspacePath, 'collections', 'dog-api')
      });

      expect(fs.readFileSync(instance.pathname, 'utf8')).toContain('path: collections/dog-api');

      const otherWorkspacePath = fs.mkdtempSync(path.join(os.tmpdir(), 'bruno-mock-store-shared-'));
      try {
        const sharedPathname = path.join(otherWorkspacePath, 'mocks', path.basename(instance.pathname));
        fs.mkdirSync(path.dirname(sharedPathname), { recursive: true });
        fs.copyFileSync(instance.pathname, sharedPathname);

        const [shared] = listMockServers(otherWorkspacePath, 'workspace-2');
        const sharedCollectionPath = path.join(otherWorkspacePath, 'collections', 'dog-api');
        expect(shared.collectionPathname).toBe(sharedCollectionPath);
        expect(shared.collectionUid).toBe(generateUidBasedOnHash(sharedCollectionPath));
      } finally {
        fs.rmSync(otherWorkspacePath, { recursive: true, force: true });
      }
    });

    it('stores the workspace directory itself as the current directory', () => {
      const instance = createServer({ sourceType: 'collection', collectionPathname: workspacePath });

      expect(fs.readFileSync(instance.pathname, 'utf8')).toContain('path: .');
      expect(listMockServers(workspacePath, 'workspace-1')[0].collectionPathname).toBe(path.resolve(workspacePath));
    });

    it('updates settings in place on save without renaming the file', () => {
      const instance = createServer();
      const renamed = saveMockServer(workspacePath, {
        ...instance,
        name: 'Renamed Mock',
        port: 4005
      });

      expect(renamed.uid).toBe(instance.uid);
      expect(renamed.pathname).toBe(instance.pathname);
      expect(renamed.name).toBe('Renamed Mock');
      expect(renamed.port).toBe(4005);
      expect(fs.readFileSync(instance.pathname, 'utf8')).toContain('name: Renamed Mock');
    });

    it('keeps the existing collection source when only the uid is provided', () => {
      const collectionPath = path.resolve('/Users/x/collections/dog-api');
      const instance = createServer({
        sourceType: 'collection',
        collectionPathname: collectionPath
      });

      const saved = saveMockServer(workspacePath, {
        uid: instance.uid,
        name: instance.name,
        port: instance.port,
        sourceType: 'collection',
        collectionUid: instance.collectionUid,
        globalDelay: 0,
        workspaceUid: 'workspace-1'
      });

      expect(saved.collectionPathname).toBe(collectionPath);
    });

    it('lists a server with an unsupported source as manual and keeps the source on save', () => {
      const urlSource = { type: 'openapi', url: 'https://api.example.com/openapi.json' };
      const mocksDir = path.join(workspacePath, 'mocks');
      fs.mkdirSync(mocksDir, { recursive: true });
      const pathname = path.join(mocksDir, 'remote.yml');
      // YAML accepts JSON, so the fixture can be written without a YAML dependency.
      fs.writeFileSync(pathname, JSON.stringify({
        mockserver: '2.0.0',
        info: { name: 'Remote Spec Mock', type: 'mock' },
        config: { port: 4005, source: urlSource }
      }), 'utf8');

      const [listed] = listMockServers(workspacePath, 'workspace-1');
      expect(listed.sourceType).toBe('manual');

      saveMockServer(workspacePath, { ...listed, port: 4006 });

      expect(fs.readFileSync(pathname, 'utf8')).toContain([
        'config:',
        '  port: 4006',
        '  source:',
        '    type: openapi',
        '    url: https://api.example.com/openapi.json'
      ].join('\n'));
    });

    it('rejects duplicate names case-insensitively, on create and rename', () => {
      createServer({ name: 'Dog API Mock' });
      expect(() => createServer({ name: 'dog api mock' })).toThrow(/already exists/);

      const other = createServer({ name: 'Cat API Mock', port: 4002 });
      expect(() => saveMockServer(workspacePath, { ...other, name: 'Dog API Mock' })).toThrow(/already exists/);
    });

    it('keeps special characters in the name and sanitizes only the filename', () => {
      const instance = createServer({ name: 'Dog / Cat: API? *v2*' });

      expect(instance.name).toBe('Dog / Cat: API? *v2*');
      expect(path.basename(instance.pathname)).toBe('Dog - Cat- API- -v2-.yml');

      invalidateMockServerFile(instance.pathname);
      expect(listMockServers(workspacePath, 'workspace-1')[0].name).toBe('Dog / Cat: API? *v2*');
    });

    it('suffixes the filename when two names sanitize to the same file', () => {
      const first = createServer({ name: 'Dog/API' });
      const second = createServer({ name: 'Dog:API', port: 4002 });

      expect(path.basename(first.pathname)).toBe('Dog-API.yml');
      expect(path.basename(second.pathname)).toBe('Dog-API 2.yml');
      expect(second.name).toBe('Dog:API');
    });

    it('falls back to a default filename when the name sanitizes to nothing', () => {
      const instance = createServer({ name: '///' });

      expect(instance.name).toBe('///');
      expect(path.basename(instance.pathname)).toBe('mock-server.yml');
    });

    it('deletes the file when the server is deleted', () => {
      const instance = createServer();
      deleteMockServer({ mockServerUid: instance.uid, workspacePath });

      expect(fs.existsSync(instance.pathname)).toBe(false);
      expect(listMockServers(workspacePath, 'workspace-1')).toEqual([]);
    });

    it('does not cache data that failed to reach disk', () => {
      const instance = createServer();
      const location = { mockServerUid: instance.uid, workspacePath };
      saveMockResponse(location, createEmptyMockResponse('Persisted response'));

      const writeSpy = jest.spyOn(fs, 'writeFileSync').mockImplementation(() => {
        throw new Error('disk full');
      });
      expect(() => saveMockResponse(location, createEmptyMockResponse('Lost response'))).toThrow('disk full');
      writeSpy.mockRestore();

      const names = listMockResponses(location).map((response) => response.name);
      expect(names).toEqual(['Persisted response']);
    });

    it('writes synchronously so an external edit after invalidation wins', () => {
      const instance = createServer();

      const externalContent = fs.readFileSync(instance.pathname, 'utf8').replace('Dog API Mock', 'Externally Renamed');
      fs.writeFileSync(instance.pathname, externalContent, 'utf8');

      invalidateMockServerFile(instance.pathname);
      const listed = listMockServers(workspacePath, 'workspace-1');
      expect(listed[0].name).toBe('Externally Renamed');
      expect(fs.readFileSync(instance.pathname, 'utf8')).toContain('Externally Renamed');
    });

    it('skips unreadable files but lists the rest', () => {
      const instance = createServer();
      fs.writeFileSync(path.join(workspacePath, 'mocks', 'broken.yml'), '- not\n- a mock server\n');

      const listed = listMockServers(workspacePath, 'workspace-1');
      expect(listed.map((item) => item.uid)).toEqual([instance.uid]);
    });
  });

  describe('mock responses', () => {
    let instance;
    let location;

    const buildResponse = (name, overrides = {}) => ({
      ...createEmptyMockResponse(name),
      ...overrides
    });

    beforeEach(() => {
      instance = createServer();
      location = { mockServerUid: instance.uid, workspacePath };
    });

    it('saves a response and assigns a deterministic uid', () => {
      const saved = saveMockResponse(location, buildResponse('Get dogs'));

      expect(saved.uid).toBeTruthy();
      expect(listMockResponses(location)).toEqual([saved]);

      invalidateMockServerFile(instance.pathname);
      const reloaded = listMockResponses(location);
      expect(reloaded).toHaveLength(1);
      expect(reloaded[0].uid).toBe(saved.uid);
      expect(reloaded[0].name).toBe('Get dogs');
    });

    it('persists responses as routes in the server file', () => {
      saveMockResponse(location, buildResponse('Get dogs', {
        request: { url: '/dogs', method: 'GET', headers: [], params: [], body: { mode: 'none' } },
        response: {
          status: 200,
          statusText: 'OK',
          headers: [{ name: 'Content-Type', value: 'application/json', enabled: true }],
          body: { type: 'json', content: '{"dogs": []}' }
        },
        rules: {
          operator: 'AND',
          conditions: [{ target: 'query', key: 'limit', operator: 'equals', value: '10' }]
        }
      }));

      const content = fs.readFileSync(instance.pathname, 'utf8');
      expect(content).toContain([
        'routes:',
        '  - info:',
        '      name: Get dogs',
        '      type: http',
        '    http:',
        '      request:',
        '        method: GET',
        '        url: /dogs',
        '      response:',
        '        status: 200',
        '        statusText: OK',
        '        headers:',
        '          - name: Content-Type',
        '            value: application/json',
        '        body:',
        '          type: json',
        '          data: \'{"dogs": []}\'',
        '    match:',
        '      operation: all',
        '      conditions:',
        '        - source: query',
        '          key: limit',
        '          operator: equals',
        '          value: "10"'
      ].join('\n'));
      expect(content).not.toContain('uid');
    });

    it('keeps the uid when a response is renamed', () => {
      const saved = saveMockResponse(location, buildResponse('Get dogs'));
      const renamed = saveMockResponse(location, { ...saved, name: 'List dogs' });

      expect(renamed.uid).toBe(saved.uid);

      invalidateMockServerFile(instance.pathname);
      const reloaded = listMockResponses(location);
      expect(reloaded[0].uid).toBe(saved.uid);
      expect(reloaded[0].name).toBe('List dogs');
    });

    it('appends a generated GET / response even when unsupported routes are present', () => {
      fs.writeFileSync(instance.pathname, [
        'mockserver: "2.0.0"',
        'info: { name: Dog API Mock, type: mock }',
        'config: { port: 4001 }',
        'routes:',
        '  - info: { name: Cart query, type: graphql }',
        '    graphql: { request: { url: /graphql }, response: { status: 200 } }',
        ''
      ].join('\n'), 'utf8');
      invalidateMockServerFile(instance.pathname);

      const created = appendMockResponses(location, [buildResponse('Root')]);

      expect(created.map((route) => route.name)).toEqual(['Root']);
      expect(listMockResponses(location).map((route) => route.name)).toEqual(['Cart query', 'Root']);
    });

    it('keeps distinct, stable uids for two routes with the same name through a rename and reload', () => {
      fs.writeFileSync(instance.pathname, [
        'mockserver: "2.0.0"',
        'info: { name: Dog API Mock, type: mock }',
        'config: { port: 4001 }',
        'routes:',
        '  - info: { name: Same, type: http }',
        '    http: { request: { method: GET, url: /a }, response: { status: 200 } }',
        '  - info: { name: Same, type: http }',
        '    http: { request: { method: GET, url: /b }, response: { status: 200 } }',
        ''
      ].join('\n'), 'utf8');
      invalidateMockServerFile(instance.pathname);

      const [first, second] = listMockResponses(location);
      expect(first.uid).not.toBe(second.uid);

      saveMockResponse(location, { ...second, name: 'Renamed' });
      invalidateMockServerFile(instance.pathname);
      const reloaded = listMockResponses(location);

      expect(reloaded.map((route) => [route.name, route.request.url, route.uid])).toEqual([
        ['Same', '/a', first.uid],
        ['Renamed', '/b', second.uid]
      ]);
    });

    describe('routes that share a name', () => {
      const writeRoutes = (routes) => {
        fs.writeFileSync(instance.pathname, [
          'mockserver: "2.0.0"',
          'info: { name: Dog API Mock, type: mock }',
          'config: { port: 4001 }',
          'routes:',
          ...routes.flatMap(([name, url]) => [
            `  - info: { name: ${name}, type: http }`,
            `    http: { request: { method: GET, url: ${url} }, response: { status: 200 } }`
          ]),
          ''
        ].join('\n'), 'utf8');
        invalidateMockServerFile(instance.pathname);
      };

      const reload = () => {
        invalidateMockServerFile(instance.pathname);
        return listMockResponses(location).map((route) => [route.name, route.request.url, route.uid]);
      };

      it('moves the uid of the renamed second occurrence, so a later same-named route gets its own uid', () => {
        writeRoutes([['Same', '/a'], ['Same', '/b']]);
        const [first, second] = listMockResponses(location);

        saveMockResponse(location, { ...second, name: 'Renamed' });
        // Someone adds another "Same" route to the file by hand; it becomes occurrence 2 again.
        writeRoutes([['Same', '/a'], ['Renamed', '/b'], ['Same', '/c']]);
        const reloaded = reload();

        expect(reloaded.slice(0, 2)).toEqual([['Same', '/a', first.uid], ['Renamed', '/b', second.uid]]);
        expect(new Set(reloaded.map(([, , uid]) => uid)).size).toBe(3);
      });

      it('keeps the second occurrence on its uid when the first occurrence is renamed', () => {
        writeRoutes([['Same', '/a'], ['Same', '/b']]);
        const [first, second] = listMockResponses(location);

        saveMockResponse(location, { ...first, name: 'Renamed' });

        expect(reload()).toEqual([['Renamed', '/a', first.uid], ['Same', '/b', second.uid]]);
      });
    });

    it.each([
      ['a notEquals rule', 'notEquals', 'notEquals'],
      ['a migrated v1 not_equals rule', 'not_equals', 'notEquals']
    ])('saves %s as text inequality and still matches it as text', (_label, operator, savedOperator) => {
      fs.writeFileSync(instance.pathname, [
        'info: { name: Dog API Mock, type: mock }',
        'mock: { port: 4001 }',
        'routes:',
        '  - name: Not one',
        '    request: { method: POST, url: /dogs }',
        '    rules:',
        `      conditions: [{ target: body, key: $.n, operator: ${operator}, value: "1.0" }]`,
        ''
      ].join('\n'), 'utf8');
      invalidateMockServerFile(instance.pathname);

      const [route] = listMockResponses(location);
      saveMockResponse(location, { ...route, response: { ...route.response, status: 201 } });

      expect(fs.readFileSync(instance.pathname, 'utf8')).toContain(`operator: ${savedOperator}\n`);

      invalidateMockServerFile(instance.pathname);
      const [reloaded] = listMockResponses(location);
      // Text inequality: the number 1 reads as "1", which differs from "1.0"; a typed `neq` coerces "1.0" to 1 and calls them equal.
      expect(matchesRules(reloaded.rules, { body: { n: 1 } })).toBe(true);
      expect(matchesRules({ ...reloaded.rules, conditions: [{ ...reloaded.rules.conditions[0], operator: 'neq' }] }, { body: { n: 1 } })).toBe(false);
      expect(matchesRules(reloaded.rules, { body: { n: '1.0' } })).toBe(false);
    });

    it('writes hand-authored docs back when synced responses replace the list', () => {
      fs.writeFileSync(instance.pathname, [
        'mockserver: "2.0.0"',
        'info: { name: Dog API Mock, type: mock }',
        'config: { port: 4001 }',
        'routes:',
        '  - info: { name: Get dog, type: http }',
        '    http: { request: { method: GET, url: /dogs/:id }, response: { status: 200 } }',
        '    docs: Hand-written notes',
        ''
      ].join('\n'), 'utf8');
      invalidateMockServerFile(instance.pathname);
      const [route] = listMockResponses(location);

      setMockServerResponses(location, [{ ...route, response: { ...route.response, body: { type: 'json', content: '{"id": 3}' } } }]);
      invalidateMockServerFile(instance.pathname);
      const [reloaded] = listMockResponses(location);

      expect(reloaded.response.body.content).toBe('{"id": 3}');
      expect(reloaded.docs).toBe('Hand-written notes');
    });

    it('rejects duplicate response names', () => {
      saveMockResponse(location, buildResponse('Get dogs'));
      expect(() => saveMockResponse(location, buildResponse('get dogs'))).toThrow(/already exists/);
    });

    it('deletes a response by uid', () => {
      const saved = saveMockResponse(location, buildResponse('Get dogs'));
      const kept = saveMockResponse(location, buildResponse('Get cats'));

      deleteMockResponse(location, saved.uid);
      expect(listMockResponses(location).map((item) => item.uid)).toEqual([kept.uid]);

      expect(() => deleteMockResponse(location, 'missing-uid')).toThrow('Mock response not found.');
    });

    it('appends responses while deduping by route key', () => {
      saveMockResponse(location, buildResponse('Get dogs', {
        request: { url: '/dogs', method: 'GET', headers: [], params: [], body: { mode: 'none' } }
      }));

      const created = appendMockResponses(location, [
        buildResponse('Get dogs again', {
          request: { url: '/dogs', method: 'GET', headers: [], params: [], body: { mode: 'none' } }
        }),
        buildResponse('Get cats', {
          request: { url: '/cats', method: 'GET', headers: [], params: [], body: { mode: 'none' } }
        })
      ]);

      expect(created).toHaveLength(1);
      expect(created[0].name).toBe('Get cats');
      expect(created[0].uid).toBeTruthy();
      expect(listMockResponses(location)).toHaveLength(2);
    });

    it('clones responses into another server with fresh uids', () => {
      const saved = saveMockResponse(location, buildResponse('Get dogs'));

      const target = createServer({ name: 'Clone Target', port: 4002 });
      const targetLocation = { mockServerUid: target.uid, workspacePath };
      const cloned = cloneMockServerResponses(location, targetLocation);

      expect(cloned).toHaveLength(1);
      expect(cloned[0].name).toBe('Get dogs');
      expect(cloned[0].uid).not.toBe(saved.uid);
      expect(listMockResponses(targetLocation)).toEqual(cloned);
    });

    it('serves watcher reads with instance and responses from one file', () => {
      const saved = saveMockResponse(location, buildResponse('Get dogs'));

      invalidateMockServerFile(instance.pathname);
      const fromFile = getMockServerFromFile(instance.pathname, 'workspace-1');

      expect(fromFile.instance.uid).toBe(instance.uid);
      expect(fromFile.instance.workspaceUid).toBe('workspace-1');
      expect(fromFile.responses).toHaveLength(1);
      expect(fromFile.responses[0].uid).toBe(saved.uid);
    });
  });

  describe('files from a newer 2.x format', () => {
    const NEWER = 'mockserver: "2.4.0"\ninfo: { name: Future Mock, type: mock }\nconfig: { port: 4040, futureOption: true }\nroutes: []\n';

    it('loads them but refuses to save, leaving the file untouched', () => {
      const pathname = path.join(workspacePath, 'mocks', 'future.yml');
      fs.mkdirSync(path.dirname(pathname), { recursive: true });
      fs.writeFileSync(pathname, NEWER, 'utf8');
      const location = { mockServerUid: getMockServerUid(pathname), workspacePath };

      const [instance] = listMockServers(workspacePath, 'workspace-1');
      expect(instance.port).toBe(4040);

      expect(() => saveMockResponse(location, createEmptyMockResponse('New'))).toThrow(/newer version of Bruno \(format 2\.4\.0\)/);
      expect(() => saveMockServer(workspacePath, { ...instance, port: 4041 })).toThrow(/newer version of Bruno/);
      expect(() => setMockServerResponses(location, [createEmptyMockResponse('Synced')])).toThrow(/newer version of Bruno/);
      expect(fs.readFileSync(pathname, 'utf8')).toBe(NEWER);
      expect(listMockResponses(location)).toEqual([]);
      expect(listMockServers(workspacePath, 'workspace-1')[0].port).toBe(4040);
    });

    it('keeps a route on its uid after a refused rename', () => {
      const pathname = path.join(workspacePath, 'mocks', 'future.yml');
      fs.mkdirSync(path.dirname(pathname), { recursive: true });
      fs.writeFileSync(pathname, NEWER.replace('routes: []', 'routes:\n  - info: { name: Get dog, type: http }\n    http: { request: { method: GET, url: /dogs }, response: { status: 200 } }'), 'utf8');
      const location = { mockServerUid: getMockServerUid(pathname), workspacePath };
      const [route] = listMockResponses(location);

      expect(() => saveMockResponse(location, { ...route, name: 'Renamed' })).toThrow(/newer version of Bruno/);

      invalidateMockServerFile(pathname);
      expect(listMockResponses(location).map(({ name, uid }) => [name, uid])).toEqual([['Get dog', route.uid]]);
    });
  });

  describe('legacy v1 files', () => {
    const V1_CONTENT = [
      'info:',
      '  name: Legacy Mock',
      '  type: mock',
      '',
      'mock:',
      '  port: 4020',
      '  delay: 100',
      '  source:',
      '    type: collection',
      '    path: /Users/x/collections/pets',
      '',
      'routes:',
      '  - name: List pets',
      '    request:',
      '      method: GET',
      '      url: /pets',
      '    response:',
      '      status: 200',
      '      body:',
      '        type: json',
      '        data: \'[{"id":1}]\'',
      '    rules:',
      '      operator: OR',
      '      conditions:',
      '        - target: header',
      '          key: x-tenant',
      '          operator: regex',
      '          value: ^acme',
      '    copiedFrom:',
      '      example: Success',
      '      requestPath: /Users/x/collections/pets/list.yml',
      ''
    ].join('\n');

    let pathname;
    let backupPathname;
    let location;

    beforeEach(() => {
      pathname = path.join(workspacePath, 'mocks', 'legacy-mock.yml');
      backupPathname = path.join(workspacePath, 'mocks', '.backup', 'legacy-mock.v1.yml');
      fs.mkdirSync(path.dirname(pathname), { recursive: true });
      fs.writeFileSync(pathname, V1_CONTENT, 'utf8');
      location = { mockServerUid: getMockServerUid(pathname), workspacePath };
    });

    afterEach(() => {
      jest.restoreAllMocks();
    });

    it('lists and serves a v1 server without touching the file', () => {
      const [instance] = listMockServers(workspacePath, 'workspace-1');

      expect(instance).toEqual(expect.objectContaining({
        name: 'Legacy Mock',
        port: 4020,
        globalDelay: 100,
        sourceType: 'collection',
        collectionPathname: path.resolve(workspacePath, '/Users/x/collections/pets')
      }));

      const [route] = listMockResponses(location);
      expect(route.name).toBe('List pets');
      expect(route.rules).toEqual({
        operator: 'OR',
        conditions: [{ target: 'header', key: 'x-tenant', operator: 'matches', value: '^acme' }]
      });
      expect(route.origin).toEqual({ type: 'opencollection', request: '/Users/x/collections/pets/list.yml', example: 'Success' });
      expect(route.legacyFormat).toBeUndefined();

      expect(fs.readFileSync(pathname, 'utf8')).toBe(V1_CONTENT);
      expect(fs.existsSync(backupPathname)).toBe(false);
    });

    it('backs up the original bytes and writes v2 on the first save', () => {
      const [route] = listMockResponses(location);
      saveMockResponse(location, { ...route, name: 'List all pets' });

      expect(fs.readFileSync(backupPathname, 'utf8')).toBe(V1_CONTENT);
      const written = fs.readFileSync(pathname, 'utf8');
      expect(written.startsWith('mockserver: 2.0.0\n')).toBe(true);
      expect(written).toContain('name: List all pets');
      expect(written).not.toContain('copiedFrom');
      expect(fs.readFileSync(path.join(path.dirname(backupPathname), '.gitignore'), 'utf8')).toBe('*\n');
      expect(fs.existsSync(path.join(workspacePath, '.gitignore'))).toBe(false);

      invalidateMockServerFile(pathname);
      const [reread] = listMockResponses(location);
      expect(reread.name).toBe('List all pets');
      expect(reread.uid).toBe(route.uid);
    });

    it('backs up on a settings save too', () => {
      const [instance] = listMockServers(workspacePath, 'workspace-1');
      saveMockServer(workspacePath, { ...instance, port: 4021 });

      expect(fs.readFileSync(backupPathname, 'utf8')).toBe(V1_CONTENT);
      expect(fs.readFileSync(pathname, 'utf8')).toContain('port: 4021');
    });

    it('writes the backup once and never overwrites an existing one', () => {
      fs.mkdirSync(path.dirname(backupPathname), { recursive: true });
      fs.writeFileSync(backupPathname, 'earlier backup', 'utf8');

      const [route] = listMockResponses(location);
      saveMockResponse(location, { ...route, name: 'First' });
      saveMockResponse(location, { ...route, name: 'Second' });

      expect(fs.readFileSync(backupPathname, 'utf8')).toBe('earlier backup');
      expect(fs.readFileSync(pathname, 'utf8')).toContain('name: Second');
    });

    it('aborts the save and keeps the v1 file when the backup cannot be written', () => {
      const writeFileSync = fs.writeFileSync;
      jest.spyOn(fs, 'writeFileSync').mockImplementation((target, ...rest) => {
        if (target === backupPathname) {
          throw new Error('EACCES: permission denied');
        }
        return writeFileSync(target, ...rest);
      });

      const [route] = listMockResponses(location);
      expect(() => saveMockResponse(location, { ...route, name: 'Blocked' })).toThrow('EACCES');

      expect(fs.readFileSync(pathname, 'utf8')).toBe(V1_CONTENT);
      expect(fs.existsSync(backupPathname)).toBe(false);

      jest.restoreAllMocks();
      saveMockResponse(location, { ...route, name: 'Unblocked' });
      expect(fs.readFileSync(backupPathname, 'utf8')).toBe(V1_CONTENT);
    });

    it('does not create a backup for files that were already v2', () => {
      const instance = createServer({ name: 'Fresh' });
      const freshLocation = { mockServerUid: instance.uid, workspacePath };

      saveMockResponse(freshLocation, createEmptyMockResponse('Route'));

      expect(fs.existsSync(path.join(workspacePath, 'mocks', '.backup'))).toBe(false);
    });

    it('removes the backup when the server is deleted', () => {
      const [route] = listMockResponses(location);
      saveMockResponse(location, { ...route, name: 'Upgraded' });
      expect(fs.existsSync(backupPathname)).toBe(true);

      deleteMockServer(location);

      expect(fs.existsSync(pathname)).toBe(false);
      expect(fs.existsSync(backupPathname)).toBe(false);
      expect(fs.existsSync(path.dirname(backupPathname))).toBe(false);
    });

    it('deletes a v1 server that was never saved and has no backup', () => {
      deleteMockServer(location);

      expect(fs.existsSync(pathname)).toBe(false);
      expect(fs.existsSync(backupPathname)).toBe(false);
    });

    it('leaves the backups of other servers alone', () => {
      const otherBackup = path.join(workspacePath, 'mocks', '.backup', 'other.v1.yml');
      fs.mkdirSync(path.dirname(otherBackup), { recursive: true });
      fs.writeFileSync(otherBackup, 'other', 'utf8');

      deleteMockServer(location);

      expect(fs.readFileSync(otherBackup, 'utf8')).toBe('other');
    });

    it('deletes the server even when its backup cannot be removed', () => {
      const [route] = listMockResponses(location);
      saveMockResponse(location, { ...route, name: 'Upgraded' });
      jest.spyOn(fs, 'rmSync').mockImplementation(() => {
        throw new Error('EBUSY: resource busy');
      });
      jest.spyOn(console, 'warn').mockImplementation(() => {});

      expect(() => deleteMockServer(location)).not.toThrow();
      expect(fs.existsSync(pathname)).toBe(false);
    });

    it('never lists the backup folder or its files as mock servers', () => {
      fs.mkdirSync(path.dirname(backupPathname), { recursive: true });
      fs.writeFileSync(backupPathname, V1_CONTENT, 'utf8');

      expect(listMockServers(workspacePath, 'workspace-1').map((instance) => instance.pathname)).toEqual([pathname]);
    });
  });
});
