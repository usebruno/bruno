import Ajv from 'ajv';
import * as YAML from 'yaml';
import stringifyMockServer from './stringifyMockServer';
import parseMockServer from './parseMockServer';
import mockServerSchema from './schema/mockserver-v2.0.0.json';
import type { BrunoHttpMockRoute, BrunoMockServer } from './types';

const validateMockServerFile = new Ajv({ allErrors: true, strict: false, validateFormats: false }).compile(mockServerSchema);

const expectSchemaValid = (content: string) => {
  const valid = validateMockServerFile(YAML.parse(content));
  expect(validateMockServerFile.errors).toBeNull();
  expect(valid).toBe(true);
};

const httpRoute = (overrides: Partial<BrunoHttpMockRoute> = {}): BrunoHttpMockRoute => ({
  name: 'Route',
  description: '',
  request: { url: '/', method: 'GET', headers: [], params: [], body: { mode: 'none' } },
  response: { status: 200, statusText: '', headers: [], body: { type: 'json', content: '' } },
  rules: { operator: 'AND', conditions: [] },
  ...overrides
});

const fullMockServer: BrunoMockServer = {
  name: 'Dog API Mock',
  summary: 'Dogs',
  version: '1.2.0',
  port: 4001,
  delay: 500,
  source: {
    type: 'collection',
    path: '/Users/x/collections/dog-api'
  },
  routes: [
    {
      name: 'Get user 200',
      description: 'Returns a user',
      docs: 'Used by the profile page',
      request: {
        url: '/users/:id',
        method: 'GET',
        headers: [{ uid: 'h1', name: 'X-Client', value: 'bruno', enabled: true }],
        params: [{ uid: 'p1', name: 'id', value: '1', type: 'path', enabled: true }],
        body: { mode: 'json', json: '{"filter": true}' }
      },
      response: {
        status: 200,
        statusText: 'OK',
        headers: [{ uid: 'rh1', name: 'Content-Type', value: 'application/json', enabled: true }],
        body: {
          type: 'json',
          content: '{"id": 1}'
        }
      },
      rules: {
        operator: 'OR',
        conditions: [
          { target: 'header', key: 'Authorization', operator: 'equals', value: 'token' },
          { target: 'body', key: '$.name', operator: 'isNotEmpty', value: '' }
        ]
      },
      origin: {
        type: 'opencollection',
        request: 'get-user.yml',
        example: 'Success'
      }
    }
  ],
  extensions: { 'x-team': 'dogs' }
};

describe('stringifyMockServer', () => {
  it('writes the format version first, then info, config and routes', () => {
    const content = stringifyMockServer(fullMockServer);

    expect(content.startsWith('mockserver: 2.0.0\n')).toBe(true);
    expect(Object.keys(YAML.parse(content))).toEqual(['mockserver', 'info', 'config', 'routes', 'extensions']);
    expect(YAML.parse(content).info).toEqual({ name: 'Dog API Mock', summary: 'Dogs', version: '1.2.0', type: 'mock' });
  });

  it('writes port, delay and an opencollection source under config', () => {
    const { config } = YAML.parse(stringifyMockServer(fullMockServer));

    expect(config).toEqual({
      port: 4001,
      delay: 500,
      source: { type: 'opencollection', path: '/Users/x/collections/dog-api' }
    });
  });

  it('writes a spec source as an openapi file source', () => {
    const { config } = YAML.parse(stringifyMockServer({
      ...fullMockServer,
      source: { type: 'spec', path: 'specs/users.yaml' }
    }));

    expect(config.source).toEqual({ type: 'openapi', path: 'specs/users.yaml' });
  });

  it('nests an http route under info and http, with rules as match', () => {
    const [route] = YAML.parse(stringifyMockServer(fullMockServer)).routes;

    expect(route.info).toEqual({ name: 'Get user 200', description: 'Returns a user', type: 'http' });
    expect(route.http.request).toEqual(expect.objectContaining({ method: 'GET', url: '/users/:id' }));
    expect(route.http.response).toEqual(expect.objectContaining({ status: 200, statusText: 'OK' }));
    expect(route.match).toEqual({
      operation: 'any',
      conditions: [
        { source: 'header', key: 'Authorization', operator: 'equals', value: 'token' },
        { source: 'body', key: '$.name', operator: 'isNotEmpty' }
      ]
    });
    expect(route.origin).toEqual({ type: 'opencollection', request: 'get-user.yml', example: 'Success' });
    expect(route.docs).toBe('Used by the profile page');
  });

  it('omits delay when zero, source when manual, and match when there are no conditions', () => {
    const parsed = YAML.parse(stringifyMockServer({
      name: 'Bare',
      port: 4000,
      delay: 0,
      source: null,
      routes: [httpRoute({ rules: { operator: 'AND', conditions: [{ target: '', key: 'x', operator: 'eq', value: 'y' }] } })]
    }));

    expect(parsed.config).toEqual({ port: 4000 });
    expect(parsed.routes[0].match).toBeUndefined();
  });

  it('does not write uids anywhere', () => {
    expect(stringifyMockServer(fullMockServer)).not.toMatch(/\buid\b/);
  });

  it('writes unsupported routes and sources back verbatim', () => {
    const graphqlRoute = {
      info: { name: 'Cart query', type: 'graphql' },
      graphql: {
        request: { method: 'POST', url: '/graphql', operationType: 'query', operationName: 'GetCart' },
        response: { status: 200, body: { type: 'json', data: '{"data": {}}' } }
      }
    };
    const urlSource = { type: 'openapi', url: 'https://api.example.com/openapi.json' };

    const parsed = YAML.parse(stringifyMockServer({
      ...fullMockServer,
      source: { type: 'unsupported', raw: urlSource },
      routes: [{ name: 'Cart query', raw: graphqlRoute }]
    }));

    expect(parsed.config.source).toEqual(urlSource);
    expect(parsed.routes).toEqual([graphqlRoute]);
  });

  it('writes files that validate against the v2 schema', () => {
    expectSchemaValid(stringifyMockServer(fullMockServer));
    expectSchemaValid(stringifyMockServer({ name: 'Bare', port: null, delay: 0, source: null, routes: [httpRoute()] }));
    expectSchemaValid(stringifyMockServer({
      ...fullMockServer,
      source: { type: 'spec', path: 'specs/users.yaml' },
      routes: [httpRoute({
        name: 'Get user by id (404 Not Found)',
        response: { status: 404, statusText: 'Not Found', headers: [], body: { type: 'json', content: '{}' } },
        origin: { type: 'openapi', path: '/users/{id}', method: 'GET', response: '404' }
      })]
    }));
  });

  it.each([
    ['json', { mode: 'json', json: '{"a": 1}' }],
    ['text', { mode: 'text', text: 'hello' }],
    ['xml', { mode: 'xml', xml: '<a/>' }],
    ['sparql', { mode: 'sparql', sparql: 'SELECT * WHERE {}' }],
    ['form-urlencoded', { mode: 'formUrlEncoded', formUrlEncoded: [{ uid: 'f1', name: 'a', value: '1', enabled: false, description: 'first' }] }],
    ['empty form-urlencoded', { mode: 'formUrlEncoded', formUrlEncoded: [] }],
    ['multipart', { mode: 'multipartForm', multipartForm: [
      { uid: 'm1', name: 'field', type: 'text', value: 'v', enabled: true },
      { uid: 'm2', name: 'upload', type: 'file', value: ['/tmp/a.png'], contentType: 'image/png', enabled: true }
    ] }],
    ['empty multipart', { mode: 'multipartForm', multipartForm: [] }],
    ['file', { mode: 'file', file: [{ uid: 'b1', filePath: '/tmp/a.bin', contentType: 'application/octet-stream', selected: true }] }],
    ['empty file', { mode: 'file', file: [] }],
    ['none', { mode: 'none' }]
  ])('writes a schema-valid file and keeps a %s request body', (_label, body) => {
    const content = stringifyMockServer({
      name: 'Bodies',
      port: 4000,
      delay: 0,
      source: null,
      routes: [httpRoute({ request: { url: '/', method: 'POST', headers: [], params: [], body } })]
    });

    expectSchemaValid(content);
    expect((parseMockServer(content).routes[0] as BrunoHttpMockRoute).request.body.mode).toBe(body.mode);
  });

  it.each(['json', 'text', 'xml', 'html'])('writes a schema-valid %s response body', (type) => {
    expectSchemaValid(stringifyMockServer({
      name: 'Responses',
      port: 4000,
      delay: 0,
      source: null,
      routes: [httpRoute({ response: { status: 200, statusText: '', headers: [], body: { type, content: 'x' } } })]
    }));
  });

  it('parse(stringify(x)) preserves all fields', () => {
    const parsed = parseMockServer(stringifyMockServer(fullMockServer));
    const route = parsed.routes[0] as BrunoHttpMockRoute;
    const original = fullMockServer.routes[0] as BrunoHttpMockRoute;

    expect(parsed.name).toBe(fullMockServer.name);
    expect(parsed.summary).toBe(fullMockServer.summary);
    expect(parsed.version).toBe(fullMockServer.version);
    expect(parsed.port).toBe(fullMockServer.port);
    expect(parsed.delay).toBe(fullMockServer.delay);
    expect(parsed.source).toEqual(fullMockServer.source);
    expect(parsed.extensions).toEqual(fullMockServer.extensions);

    expect(route.name).toBe(original.name);
    expect(route.description).toBe(original.description);
    expect(route.docs).toBe(original.docs);
    expect(route.request.url).toBe(original.request.url);
    expect(route.request.method).toBe(original.request.method);
    expect(route.request.headers).toEqual([expect.objectContaining({ name: 'X-Client', value: 'bruno', enabled: true })]);
    expect(route.request.params).toEqual([expect.objectContaining({ name: 'id', value: '1', type: 'path', enabled: true })]);
    expect(route.request.body.mode).toBe('json');
    expect(route.request.body.json).toBe('{"filter": true}');
    expect(route.response).toEqual({
      ...original.response,
      headers: [expect.objectContaining({ name: 'Content-Type', value: 'application/json', enabled: true })]
    });
    expect(route.rules).toEqual(original.rules);
    expect(route.origin).toEqual(original.origin);
  });

  it('stringify(parse(file)) keeps unsupported routes and sources byte-for-byte equivalent', () => {
    const file = {
      mockserver: '2.0.0',
      info: { name: 'Mixed', type: 'mock' },
      config: { port: 4000, source: { type: 'openapi', url: 'https://api.example.com/openapi.json' } },
      routes: [
        { info: { name: 'Cart query', type: 'graphql' }, graphql: { request: { url: '/graphql' }, response: { status: 200 } } },
        { info: { name: 'Get user', type: 'grpc' }, grpc: { request: { method: 'users.Users/Get' } } }
      ]
    };

    const written = YAML.parse(stringifyMockServer(parseMockServer(JSON.stringify(file))));

    expect(written).toEqual(file);
  });

  it('keeps an origin kind it does not model through parse and stringify', () => {
    const origin = { type: 'postman', collection: 'pets.json', item: 'Get pet' };
    const file = {
      mockserver: '2.0.0',
      info: { name: 'Origins', type: 'mock' },
      config: { port: 4000 },
      routes: [{
        info: { name: 'Get pet', type: 'http' },
        http: { request: { method: 'GET', url: '/pets/:id' }, response: { status: 200 } },
        origin
      }]
    };

    expect(YAML.parse(stringifyMockServer(parseMockServer(JSON.stringify(file)))).routes[0].origin).toEqual(origin);
  });

  it('writes back route entries that are not objects, and a `target` condition as `source`', () => {
    const file = [
      'mockserver: "2.0.0"',
      'routes:',
      '  - just a string',
      '  - info: { name: Hand edited, type: http }',
      '    http:',
      '      request: { method: GET, url: / }',
      '      response: { status: 200 }',
      '    match:',
      '      conditions:',
      '        - { target: query, key: page, operator: eq, value: "2" }',
      ''
    ].join('\n');

    const written = YAML.parse(stringifyMockServer(parseMockServer(file)));

    expect(written.routes[0]).toBe('just a string');
    expect(written.routes[1].match.conditions).toEqual([{ source: 'query', key: 'page', operator: 'eq', value: '2' }]);
  });

  it('keeps a disabled response header disabled, in a schema-valid file', () => {
    const route = httpRoute({
      response: {
        status: 200,
        statusText: '',
        headers: [
          { uid: 'h1', name: 'X-On', value: '1', enabled: true },
          { uid: 'h2', name: 'X-Off', value: '0', enabled: false }
        ],
        body: { type: 'json', content: '{}' }
      }
    });
    const content = stringifyMockServer({ name: 'Headers', port: 4000, delay: 0, source: null, routes: [route] });

    expectSchemaValid(content);
    expect(YAML.parse(content).routes[0].http.response.headers).toEqual([
      { name: 'X-On', value: '1' },
      { name: 'X-Off', value: '0', disabled: true }
    ]);
    expect((parseMockServer(content).routes[0] as BrunoHttpMockRoute).response.headers.map((h) => [h.name, h.enabled]))
      .toEqual([['X-On', true], ['X-Off', false]]);
  });

  it('keeps a whitespace-only rule value', () => {
    const route = httpRoute({ rules: { operator: 'AND', conditions: [{ target: 'query', key: 'q', operator: 'equals', value: ' ' }] } });

    const parsed = parseMockServer(stringifyMockServer({ name: 'Spaces', port: 4000, delay: 0, source: null, routes: [route] }));

    expect((parsed.routes[0] as BrunoHttpMockRoute).rules.conditions[0].value).toBe(' ');
  });

  it('round-trips multiline json response bodies byte-safely', () => {
    const content = '{\n  "id": 1,\n  "name": "rex: \'good\' dog"\n}';
    const parsed = parseMockServer(stringifyMockServer({
      name: 'Mock',
      port: 4000,
      delay: 0,
      source: null,
      routes: [httpRoute({ response: { status: 200, statusText: 'OK', headers: [], body: { type: 'json', content } } })]
    }));

    expect((parsed.routes[0] as BrunoHttpMockRoute).response.body.content).toBe(content);
  });
});
