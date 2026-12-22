import parseMockServer from './parseMockServer';
import stringifyMockServer from './stringifyMockServer';
import type { BrunoHttpMockRoute, BrunoUnsupportedMockRoute } from './types';

describe('parseMockServer', () => {
  it('parses a full mock server file', () => {
    const mockServer = parseMockServer(`
mockserver: "2.0.0"
info:
  name: Dog API Mock
  summary: Dogs
  version: 1.2.0
  type: mock

config:
  port: 4001
  delay: 250
  source:
    type: opencollection
    path: /Users/x/collections/dog-api

routes:
  - info:
      name: Get user 200
      description: Returns a user
      type: http
    http:
      request:
        method: GET
        url: /users/:id
        headers:
          - name: X-Client
            value: bruno
      response:
        status: 200
        statusText: OK
        headers:
          - name: Content-Type
            value: application/json
        body:
          type: json
          data: |-
            {"id": 1}
    match:
      operation: any
      conditions:
        - source: query
          key: token
          operator: equals
          value: abc
    origin:
      type: opencollection
      request: get-user.yml
      example: Success
    docs: Used by the profile page

extensions:
  x-team: dogs
`);

    expect(mockServer.name).toBe('Dog API Mock');
    expect(mockServer.summary).toBe('Dogs');
    expect(mockServer.version).toBe('1.2.0');
    expect(mockServer.port).toBe(4001);
    expect(mockServer.delay).toBe(250);
    expect(mockServer.source).toEqual({ type: 'collection', path: '/Users/x/collections/dog-api' });
    expect(mockServer.extensions).toEqual({ 'x-team': 'dogs' });

    expect(mockServer.routes).toHaveLength(1);
    const route = mockServer.routes[0] as BrunoHttpMockRoute;
    expect(route.name).toBe('Get user 200');
    expect(route.description).toBe('Returns a user');
    expect(route.request.method).toBe('GET');
    expect(route.request.url).toBe('/users/:id');
    expect(route.request.headers[0]).toEqual(
      expect.objectContaining({ name: 'X-Client', value: 'bruno', enabled: true })
    );
    expect(route.request.headers[0].uid).toBeTruthy();
    expect(route.response.status).toBe(200);
    expect(route.response.body).toEqual({ type: 'json', content: '{"id": 1}' });
    expect(route.rules).toEqual({
      operator: 'OR',
      conditions: [{ target: 'query', key: 'token', operator: 'equals', value: 'abc' }]
    });
    expect(route.origin).toEqual({ type: 'opencollection', request: 'get-user.yml', example: 'Success' });
    expect(route.docs).toBe('Used by the profile page');
  });

  it('applies safe defaults for a minimal file', () => {
    const mockServer = parseMockServer('mockserver: "2.0.0"\ninfo:\n  name: Tiny Mock\n');

    expect(mockServer).toEqual({
      name: 'Tiny Mock',
      port: null,
      delay: 0,
      source: null,
      routes: []
    });
  });

  it('defaults http route request/response blocks that are missing', () => {
    const mockServer = parseMockServer(`
mockserver: "2.0.0"
routes:
  - info:
      name: Bare route
      type: http
`);

    const route = mockServer.routes[0] as BrunoHttpMockRoute;
    expect(route.request.url).toBe('/');
    expect(route.request.method).toBe('GET');
    expect(route.request.body.mode).toBe('none');
    expect(route.response.status).toBe(200);
    expect(route.response.body).toEqual({ type: 'json', content: '' });
    expect(route.rules).toEqual({ operator: 'AND', conditions: [] });
    expect(route.origin).toBeUndefined();
    expect(route.docs).toBeUndefined();
  });

  it('reads an http route that has an http block but no info.type', () => {
    const mockServer = parseMockServer(`
mockserver: "2.0.0"
routes:
  - info:
      name: Untyped
    http:
      request:
        method: POST
        url: /things
      response:
        status: 201
`);

    const route = mockServer.routes[0] as BrunoHttpMockRoute;
    expect(route.request.method).toBe('POST');
    expect(route.response.status).toBe(201);
  });

  it('normalizes a description object to its content', () => {
    const mockServer = parseMockServer(`
mockserver: "2.0.0"
routes:
  - info:
      name: Described
      type: http
      description:
        content: Returns **one** user
        type: text/markdown
    http:
      request: { method: GET, url: / }
      response: { status: 200 }
`);

    expect((mockServer.routes[0] as BrunoHttpMockRoute).description).toBe('Returns **one** user');
  });

  it('maps an openapi file source to a spec source', () => {
    const mockServer = parseMockServer(`
mockserver: "2.0.0"
config:
  port: 4000
  source:
    type: openapi
    path: specs/users.yaml
`);

    expect(mockServer.source).toEqual({ type: 'spec', path: 'specs/users.yaml' });
  });

  it.each([
    ['an openapi url source', { type: 'openapi', url: 'https://api.example.com/openapi.json' }],
    ['a source kind it does not model', { type: 'postman', path: 'x.json' }],
    ['a known source kind without a path', { type: 'opencollection' }]
  ])('keeps %s verbatim as unsupported', (_label, source) => {
    const mockServer = parseMockServer(JSON.stringify({ mockserver: '2.0.0', config: { port: 4000, source } }));

    expect(mockServer.source).toEqual({ type: 'unsupported', raw: source });
  });

  it('keeps routes of an unmodelled type verbatim', () => {
    const graphqlRoute = {
      info: { name: 'Cart query', type: 'graphql' },
      graphql: {
        request: { method: 'POST', url: '/graphql', operationType: 'query', operationName: 'GetCart' },
        response: { status: 200, body: { type: 'json', data: '{}' } }
      }
    };
    const grpcRoute = { info: { name: 'Get user', type: 'grpc' }, grpc: { request: { method: 'users.Users/Get' } } };

    const mockServer = parseMockServer(JSON.stringify({ mockserver: '2.0.0', routes: [graphqlRoute, grpcRoute] }));

    expect(mockServer.routes).toEqual([
      { name: 'Cart query', raw: graphqlRoute },
      { name: 'Get user', raw: grpcRoute }
    ] satisfies BrunoUnsupportedMockRoute[]);
  });

  it('keeps an origin exactly as written', () => {
    const mockServer = parseMockServer(`
mockserver: "2.0.0"
routes:
  - info: { name: Get user, type: http }
    http:
      request: { method: GET, url: /users/:id }
      response: { status: 404 }
    origin:
      type: openapi
      path: /users/{id}
      method: GET
      response: 404
`);

    expect((mockServer.routes[0] as BrunoHttpMockRoute).origin).toEqual({ type: 'openapi', path: '/users/{id}', method: 'GET', response: 404 });
  });

  it('clears an "OK" status text on non-200 responses', () => {
    const mockServer = parseMockServer(`
mockserver: "2.0.0"
routes:
  - info: { name: Missing, type: http }
    http:
      request: { method: GET, url: / }
      response: { status: 404, statusText: OK }
`);

    expect((mockServer.routes[0] as BrunoHttpMockRoute).response.statusText).toBe('');
  });

  it('keeps route entries that are not objects instead of dropping them', () => {
    const mockServer = parseMockServer(`
mockserver: "2.0.0"
routes:
  - just a string
  - ~
  - info: { name: Real, type: http }
    http:
      request: { method: GET, url: /real }
      response: { status: 200 }
`);

    expect(mockServer.routes).toHaveLength(3);
    expect(mockServer.routes[0]).toEqual({ name: 'Untitled Mock Response', raw: 'just a string' });
    expect(mockServer.routes[1]).toEqual({ name: 'Untitled Mock Response', raw: null });
    expect((mockServer.routes[2] as BrunoHttpMockRoute).request.url).toBe('/real');
  });

  it('reads a condition written with the v1 `target` key', () => {
    const mockServer = parseMockServer(`
mockserver: "2.0.0"
routes:
  - info: { name: Hand edited, type: http }
    http:
      request: { method: GET, url: / }
      response: { status: 200 }
    match:
      conditions:
        - { target: query, key: page, operator: eq, value: "2" }
        - { source: header, target: query, key: x-a, operator: eq, value: b }
`);

    expect((mockServer.routes[0] as BrunoHttpMockRoute).rules.conditions).toEqual([
      { target: 'query', key: 'page', operator: 'eq', value: '2' },
      { target: 'header', key: 'x-a', operator: 'eq', value: 'b' }
    ]);
  });

  it('reads a v2-shaped file that lost its version key as v2, not as a v1 file to migrate', () => {
    const mockServer = parseMockServer(`
info: { name: Versionless, type: mock }
config: { port: 4100 }
routes:
  - info: { name: Pets, type: http }
    http:
      request: { method: GET, url: /pets }
      response: { status: 201 }
`);

    expect(mockServer.legacyFormat).toBeUndefined();
    expect(mockServer.port).toBe(4100);
    expect((mockServer.routes[0] as BrunoHttpMockRoute).request.url).toBe('/pets');
    expect((mockServer.routes[0] as BrunoHttpMockRoute).response.status).toBe(201);
  });

  it('still migrates a v1 file that also has a stray config key', () => {
    const mockServer = parseMockServer(`
info: { name: Hybrid, type: mock }
mock: { port: 4000 }
config: { port: 9999 }
routes:
  - name: Pets
    request: { method: GET, url: /pets }
    response: { status: 200, body: { type: json, data: '[]' } }
`);

    expect(mockServer.legacyFormat).toBe(true);
    expect(mockServer.port).toBe(4000);
    expect((mockServer.routes[0] as BrunoHttpMockRoute).request.url).toBe('/pets');
  });

  it('migrates v1 routes even when the file has a config block and no mock block', () => {
    const mockServer = parseMockServer(`
info: { name: Half Edited, type: mock }
config: { port: 4300 }
routes:
  - name: Pets
    request: { method: GET, url: /pets }
    response: { status: 200 }
`);

    expect(mockServer.legacyFormat).toBe(true);
    const [route] = mockServer.routes as BrunoHttpMockRoute[];
    expect(route.name).toBe('Pets');
    expect(route.request.url).toBe('/pets');
  });

  it('reads a versionless file with only a config block as v2', () => {
    const mockServer = parseMockServer('info: { name: Bare v2, type: mock }\nconfig: { port: 4400 }\n');

    expect(mockServer.legacyFormat).toBeUndefined();
    expect(mockServer.port).toBe(4400);
  });

  it('keeps flat entries verbatim when they sit beside v2 routes in a versionless file', () => {
    const mockServer = parseMockServer(`
config: { port: 4500 }
routes:
  - info: { name: New style, type: http }
    http:
      request: { method: GET, url: /new }
      response: { status: 200 }
  - name: Old style
    request: { method: GET, url: /old }
`);

    expect(mockServer.legacyFormat).toBeUndefined();
    expect((mockServer.routes[0] as BrunoHttpMockRoute).request.url).toBe('/new');
    expect(mockServer.routes[1]).toEqual({ name: 'Untitled Mock Response', raw: { name: 'Old style', request: { method: 'GET', url: '/old' } } });
  });

  it.each([
    ['2.3.1', '2.3.1'],
    ['2.1.0', '2.1.0'],
    ['2.0.0', undefined],
    ['2.0.7', undefined]
  ])('flags format %s as newer than this version writes: %s', (version, expected) => {
    expect(parseMockServer(`mockserver: "${version}"\ninfo:\n  name: Later\n`).newerFormatVersion).toBe(expected);
  });

  it.each([
    ['request headers that are not a list', 'request: { method: GET, url: /, headers: bad }\n      response: { status: 200 }'],
    ['response headers with a non-object entry', 'request: { method: GET, url: / }\n      response: { status: 200, headers: [oops] }'],
    ['a request body that is not an object', 'request: { method: POST, url: /, body: plain }\n      response: { status: 200 }'],
    ['params that are not a list', 'request: { method: GET, url: /, params: 3 }\n      response: { status: 200 }']
  ])('keeps an http route with %s verbatim instead of failing the whole file', (_label, http) => {
    const content = `mockserver: "2.0.0"\nroutes:\n  - info: { name: Odd, type: http }\n    http:\n      ${http}\n`;

    const [route] = parseMockServer(content).routes;

    expect(route).toEqual({ name: 'Odd', raw: expect.objectContaining({ info: { name: 'Odd', type: 'http' } }) });
  });

  it('treats empty (null) http parts as absent', () => {
    const [route] = parseMockServer(`
mockserver: "2.0.0"
routes:
  - info: { name: Sparse, type: http }
    http:
      request: { method: GET, url: /sparse, headers: ~ }
      response: { status: 200, headers: ~ }
`).routes as BrunoHttpMockRoute[];

    expect(route.request.url).toBe('/sparse');
    expect(route.request.headers).toEqual([]);
  });

  it.each(['form-urlencoded', 'multipart-form', 'file'])('keeps a %s route whose body data is not a list verbatim, and still reads the valid routes', (type) => {
    const brokenRoute = {
      info: { name: 'Broken body', type: 'http' },
      http: { request: { method: 'POST', url: '/broken', body: { type, data: 'bad' } }, response: { status: 200 } }
    };
    const validRoute = { info: { name: 'Valid', type: 'http' }, http: { request: { method: 'GET', url: '/ok' }, response: { status: 200 } } };

    const mockServer = parseMockServer(JSON.stringify({ mockserver: '2.0.0', routes: [brokenRoute, validRoute] }));

    expect(mockServer.routes[0]).toEqual({ name: 'Broken body', raw: brokenRoute });
    expect((mockServer.routes[1] as BrunoHttpMockRoute).request.url).toBe('/ok');
  });

  it.each([
    ['response data is an object', { request: { method: 'GET', url: '/broken' }, response: { status: 200, body: { type: 'json', data: { id: 1, name: 'Example' } } } }],
    ['response data is a list', { request: { method: 'GET', url: '/broken' }, response: { status: 200, body: { type: 'json', data: [1, 2] } } }],
    ['json request data is an object', { request: { method: 'POST', url: '/broken', body: { type: 'json', data: { id: 1 } } }, response: { status: 200 } }]
  ])('keeps a route whose %s verbatim instead of reading it as text', (_label, http) => {
    const brokenRoute = { info: { name: 'Broken body', type: 'http' }, http };
    const validRoute = { info: { name: 'Valid', type: 'http' }, http: { request: { method: 'GET', url: '/ok' }, response: { status: 200, body: { type: 'json', data: '{"id":1,"name":"Example"}' } } } };

    const mockServer = parseMockServer(JSON.stringify({ mockserver: '2.0.0', routes: [brokenRoute, validRoute] }));

    expect(mockServer.routes[0]).toEqual({ name: 'Broken body', raw: brokenRoute });
    expect((mockServer.routes[1] as BrunoHttpMockRoute).response.body.content).toBe('{"id":1,"name":"Example"}');
    expect(parseMockServer(stringifyMockServer(mockServer)).routes[0]).toEqual({ name: 'Broken body', raw: brokenRoute });
  });

  it('reads a scalar response data as text', () => {
    const [route] = parseMockServer(JSON.stringify({
      mockserver: '2.0.0',
      routes: [{ info: { name: 'Number', type: 'http' }, http: { request: { method: 'GET', url: '/n' }, response: { status: 200, body: { type: 'text', data: 42 } } } }]
    })).routes as BrunoHttpMockRoute[];

    expect(route.response.body.content).toBe('42');
  });

  it('reads a form body whose data is a list of entries', () => {
    const [route] = parseMockServer(`
mockserver: "2.0.0"
routes:
  - info: { name: Form, type: http }
    http:
      request:
        method: POST
        url: /form
        body: { type: form-urlencoded, data: [{ name: a, value: "1" }] }
      response: { status: 200 }
`).routes as BrunoHttpMockRoute[];

    expect(route.request.body.formUrlEncoded).toEqual([expect.objectContaining({ name: 'a', value: '1' })]);
  });

  it('throws on non-object content', () => {
    expect(() => parseMockServer('- a\n- b\n')).toThrow('Invalid mock server file');
  });

  it.each([
    ['not a version string', 'mockserver: yes\n', 'Unsupported mock server file format'],
    ['an older major', 'mockserver: "1.0.0"\n', 'Unsupported mock server file format'],
    ['a newer major', 'mockserver: "3.0.0"\n', 'written by a newer version of Bruno']
  ])('rejects a format version that is %s', (_label, content, message) => {
    expect(() => parseMockServer(content)).toThrow(message);

    try {
      parseMockServer(content);
    } catch (error: any) {
      expect(error.code).toBe('MOCK_SERVER_FORMAT_UNSUPPORTED');
    }
  });

  it('accepts a newer minor version of the same major', () => {
    expect(parseMockServer('mockserver: "2.3.1"\ninfo:\n  name: Later\n').name).toBe('Later');
  });
});
