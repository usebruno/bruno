import { describe, it, expect } from '@jest/globals';
import openApiToBruno, { parseOpenApiCollection } from '../../src/openapi/openapi-to-bruno';
import { parseSwagger2Collection } from '../../src/openapi/swagger2-to-bruno';

const securitySchemes = {
  bearerAuth: { type: 'http', scheme: 'bearer' },
  basicAuth: { type: 'http', scheme: 'basic' },
  apiKeyHeader: { type: 'apiKey', in: 'header', name: 'X-API-Key' },
  apiKeyQuery: { type: 'apiKey', in: 'query', name: 'api_key' },
  oauth: {
    type: 'oauth2',
    flows: { clientCredentials: { tokenUrl: 'https://auth.example.com/token', scopes: { read: 'Read', write: 'Write' } } }
  }
};

const buildPaths = (paths) => Object.fromEntries(Object.entries(paths).map(([path, operationSecurity]) => [
  path,
  { get: { ...(operationSecurity !== undefined && { security: operationSecurity }), responses: { 200: { description: 'OK' } } } }
]));

const buildSpec = ({ security, paths }) => ({
  openapi: '3.0.3',
  info: { title: 'Auth API', version: '1.0' },
  servers: [{ url: 'https://example.com' }],
  ...(security !== undefined && { security }),
  components: { securitySchemes },
  paths: buildPaths(paths)
});

const flattenItems = (items) => items.flatMap((item) => (item.type === 'folder' ? flattenItems(item.items) : [item]));
const foldersIn = (items) => items.flatMap((item) => (item.type === 'folder' ? [item, ...foldersIn(item.items)] : []));
const requestsOf = (collection) => flattenItems(collection.items);
const requestAt = (collection, path) => requestsOf(collection).find((item) => item.request.url === `{{baseUrl}}${path}`).request;
const authModes = (collection) => Object.fromEntries(requestsOf(collection).map((item) => [item.request.url.replace('{{baseUrl}}', ''), item.request.auth.mode]));
const placed = (spec, options = {}) => openApiToBruno(spec, { ...options, authPlacement: 'collection' });

describe('openapi-to-bruno collection auth placement', () => {
  it('rejects a custom base URL variable used by inherited bearer auth', () => {
    const spec = buildSpec({ security: [{ bearerAuth: [] }], paths: { '/orders': undefined } });
    expect(() => parseOpenApiCollection(spec, { baseUrlVariable: 'token' })).toThrow(/"token" conflicts with an auth variable/);
  });

  it.each([
    ['basicAuth', 'password'],
    ['apiKeyQuery', 'apiKey'],
    ['oauth', 'oauth_client_secret']
  ])('checks the operation server against %s placeholders', (scheme, baseUrlVariable) => {
    const spec = buildSpec({ paths: { '/orders': [{ [scheme]: [] }] } });
    spec.paths['/orders'].get.servers = [{ url: 'https://orders.example.com' }];
    expect(() => parseOpenApiCollection(spec, { baseUrlVariable, groupBy: 'path' })).toThrow(/conflicts with an auth variable/);
  });

  it('allows explicit OAuth URLs and protects generated endpoint defaults', () => {
    const spec = buildSpec({ security: [{ oauth: [] }], paths: { '/orders': undefined } });
    spec.components.securitySchemes = {
      oauth: { type: 'oauth2', flows: { clientCredentials: { tokenUrl: '{{ordersUrl}}', scopes: {} } } }
    };
    const collection = parseOpenApiCollection(spec, { baseUrlVariable: 'ordersUrl' });
    expect(collection.root.request.auth.oauth2.accessTokenUrl).toBe('{{ordersUrl}}');
    expect(() => parseOpenApiCollection(spec, { baseUrlVariable: 'oauth_authorize_url' })).toThrow(/conflicts with an auth variable/);
  });

  it('allows token as the base URL variable when the bearer scheme is unused', () => {
    const spec = buildSpec({ security: [{ oauth: [] }], paths: { '/orders': undefined } });
    const collection = openApiToBruno(spec, { baseUrlVariable: 'token' });
    expect(collection.items[0].request.url).toBe('{{token}}/orders');
    expect(collection.root.request.auth.oauth2.accessTokenUrl).toBe('https://auth.example.com/token');
  });

  const mixedSpec = buildSpec({
    security: [{ bearerAuth: [] }],
    paths: {
      '/declared': [{ bearerAuth: [] }],
      '/global': undefined,
      '/basic': [{ basicAuth: [] }],
      '/public': []
    }
  });

  it.each(['request', undefined, 'Collection', true])('leaves the output unchanged when authPlacement is %p', (authPlacement) => {
    const collection = openApiToBruno(mixedSpec, { authPlacement });

    expect(collection).toEqual(openApiToBruno(mixedSpec));
    expect(authModes(collection)).toEqual({ '/declared': 'bearer', '/global': 'inherit', '/basic': 'basic', '/public': 'none' });
  });

  it('puts the global scheme on the collection and lets operations with that scheme inherit it', () => {
    const collection = placed(mixedSpec);

    expect(collection.root.request.auth).toMatchObject({ mode: 'bearer', bearer: { token: '{{token}}' } });
    expect(authModes(collection)).toEqual({ '/declared': 'inherit', '/global': 'inherit', '/basic': 'basic', '/public': 'none' });
    expect(requestAt(collection, '/basic').auth.basic).toEqual({ username: '{{username}}', password: '{{password}}' });
  });

  it('promotes the scheme every secured operation shares when the spec has no global security', () => {
    const spec = buildSpec({
      paths: {
        '/orders': [{ apiKeyHeader: [] }],
        '/invoices': [{ apiKeyHeader: [] }, { bearerAuth: [] }],
        '/health': undefined,
        '/status': [],
        '/catalog': [{}],
        '/products': [{}, { apiKeyHeader: [] }]
      }
    });
    const collection = placed(spec);

    expect(collection.root.request.auth).toMatchObject({ mode: 'apikey', apikey: { key: 'X-API-Key', value: '{{apiKey}}', placement: 'header' } });
    expect(authModes(collection)).toEqual({
      '/orders': 'inherit',
      '/invoices': 'inherit',
      '/health': 'none',
      '/status': 'none',
      '/catalog': 'none',
      '/products': 'inherit'
    });
  });

  it('keeps explicit auth and promotes nothing when secured operations use different schemes', () => {
    const spec = buildSpec({ paths: { '/orders': [{ bearerAuth: [] }], '/reports': [{ basicAuth: [] }], '/health': undefined } });
    const collection = placed(spec);

    expect(collection.root.request.auth.mode).toBe('none');
    expect(authModes(collection)).toEqual({ '/orders': 'bearer', '/reports': 'basic', '/health': 'inherit' });
  });

  it('adds no api key header or query param to operations that inherit the collection scheme', () => {
    const spec = buildSpec({ security: [{ apiKeyHeader: [] }], paths: { '/orders': [{ apiKeyHeader: [] }], '/search': [{ apiKeyQuery: [] }] } });
    const collection = placed(spec);

    expect(requestAt(collection, '/orders').auth.mode).toBe('inherit');
    expect(requestAt(collection, '/orders').headers).toEqual([]);
    expect(requestAt(collection, '/search').auth).toMatchObject({ mode: 'apikey', apikey: { key: 'api_key', placement: 'queryparams' } });
    expect(requestAt(collection, '/search').params.map((param) => param.name)).toEqual(['api_key']);
  });

  it('uses the first global scheme that is defined and ignores references to undefined schemes', () => {
    const withFallback = placed(buildSpec({ security: [{ missing: [] }, { bearerAuth: [] }], paths: { '/orders': [{ bearerAuth: [] }] } }));
    expect(withFallback.root.request.auth.mode).toBe('bearer');
    expect(authModes(withFallback)).toEqual({ '/orders': 'inherit' });

    const undefinedOnly = placed(buildSpec({ paths: { '/orders': [{ missing: [] }], '/items': [{ constructor: [] }] } }));
    expect(undefinedOnly.root.request.auth.mode).toBe('none');
    expect(authModes(undefinedOnly)).toEqual({ '/orders': 'inherit', '/items': 'inherit' });
  });

  it('never gives a scheme named "undefined" to operations that name no scheme', () => {
    const spec = {
      ...buildSpec({ paths: { '/public': [], '/plain': undefined, '/anonymous': [{}] } }),
      components: { securitySchemes: { undefined: { type: 'http', scheme: 'bearer' } } }
    };

    expect(authModes(openApiToBruno(spec))).toEqual({ '/public': 'none', '/plain': 'inherit', '/anonymous': 'none' });
    expect(authModes(placed(spec))).toEqual({ '/public': 'none', '/plain': 'inherit', '/anonymous': 'none' });
  });

  it('gives no auth only to operations whose every requirement allows anonymous access', () => {
    const spec = buildSpec({
      security: [{ bearerAuth: [] }],
      paths: { '/catalog': [{}], '/featured': [{}, {}], '/products': [{}, { bearerAuth: [] }], '/orders': [{ bearerAuth: [] }, {}] }
    });

    expect(authModes(openApiToBruno(spec))).toEqual({ '/catalog': 'none', '/featured': 'none', '/products': 'inherit', '/orders': 'bearer' });
    expect(authModes(placed(spec))).toEqual({ '/catalog': 'none', '/featured': 'none', '/products': 'inherit', '/orders': 'inherit' });
  });

  it('treats only an empty list or empty requirements as needing no auth', () => {
    const spec = buildSpec({
      security: [{ bearerAuth: [] }],
      paths: { '/null': [null], '/string': ['bearerAuth'], '/nested': [[]], '/proto': JSON.parse('[{ "__proto__": [] }]') }
    });
    const expected = { '/null': 'inherit', '/string': 'inherit', '/nested': 'inherit', '/proto': 'inherit' };

    expect(authModes(openApiToBruno(spec))).toEqual(expected);
    expect(authModes(placed(spec))).toEqual(expected);
  });

  it('keeps the first scheme of a requirement that also names __proto__', () => {
    const spec = buildSpec({ paths: { '/orders': JSON.parse('[{ "apiKeyHeader": [], "__proto__": [] }]') } });

    expect(requestAt(openApiToBruno(spec), '/orders').auth.mode).toBe('apikey');
    expect(requestAt(placed(spec), '/orders').auth.mode).toBe('inherit');
  });

  it('lets an oauth2 operation inherit the collection scheme whatever scopes it requests', () => {
    const collection = placed(buildSpec({ security: [{ oauth: ['read', 'write'] }], paths: { '/orders': [{ oauth: ['read'] }] } }));

    expect(collection.root.request.auth).toMatchObject({ mode: 'oauth2', oauth2: { grantType: 'client_credentials', scope: 'read write' } });
    expect(authModes(collection)).toEqual({ '/orders': 'inherit' });
  });

  it('applies to folders and requests when grouping by path', () => {
    const spec = buildSpec({ security: [{ bearerAuth: [] }], paths: { '/orders/{id}': [{ bearerAuth: [] }], '/orders/{id}/items': [] } });
    const collection = placed(spec, { groupBy: 'path' });

    const folders = foldersIn(collection.items);
    expect(folders.length).toBeGreaterThan(0);
    expect(folders.map((folder) => folder.root.request.auth.mode)).toEqual(folders.map(() => 'inherit'));
    expect(authModes(collection)).toEqual({ '/orders/:id': 'inherit', '/orders/:id/items': 'none' });
  });

  describe('on a sync, which passes the current collection auth', () => {
    const bearerCollection = { mode: 'bearer', bearer: { token: 'my-secret-token' } };
    const syncedWith = (spec, collectionAuth) => authModes(placed(spec, { collectionAuth }));
    const addsApiKeyOperation = buildSpec({ paths: { '/a': [{ bearerAuth: [] }], '/b': [{ bearerAuth: [] }], '/public': undefined, '/c': [{ apiKeyHeader: [] }] } });

    it('keeps the scheme that matches the collection auth after an operation with another scheme is added', () => {
      expect(syncedWith(addsApiKeyOperation, bearerCollection)).toEqual({ '/a': 'inherit', '/b': 'inherit', '/public': 'none', '/c': 'apikey' });
    });

    it('lets nothing inherit when no scheme matches the collection auth', () => {
      expect(syncedWith(addsApiKeyOperation, { mode: 'none' })).toEqual({ '/a': 'bearer', '/b': 'bearer', '/public': 'inherit', '/c': 'apikey' });
    });

    it('matches an api key scheme by its name and placement', () => {
      const spec = buildSpec({ paths: { '/orders': [{ apiKeyHeader: [] }], '/search': [{ apiKeyQuery: [] }] } });
      const queryKey = { mode: 'apikey', apikey: { key: 'api_key', value: 'secret', placement: 'queryparams' } };

      expect(syncedWith(spec, queryKey)).toEqual({ '/orders': 'apikey', '/search': 'inherit' });
    });

    it('takes the scheme every secured operation shares when several schemes match the collection auth', () => {
      const withTwoBearers = (paths) => ({ ...buildSpec({ paths }), components: { securitySchemes: { ...securitySchemes, adminBearer: { type: 'http', scheme: 'bearer' } } } });

      expect(syncedWith(withTwoBearers({ '/orders': [{ bearerAuth: [] }] }), bearerCollection)).toEqual({ '/orders': 'inherit' });
      expect(syncedWith(withTwoBearers({ '/orders': [{ bearerAuth: [] }], '/admin': [{ adminBearer: [] }] }), bearerCollection)).toEqual({ '/orders': 'bearer', '/admin': 'bearer' });
    });
  });
});

describe('openapi-to-bruno collection auth placement for Swagger 2.0 specs', () => {
  const securityDefinitions = {
    basicAuth: { type: 'basic' },
    apiKeyHeader: { type: 'apiKey', in: 'header', name: 'X-API-Key' },
    apiKeyQuery: { type: 'apiKey', in: 'query', name: 'api_key' },
    oauth: { type: 'oauth2', flow: 'application', tokenUrl: 'https://auth.example.com/token', scopes: { read: 'Read', write: 'Write' } }
  };

  const buildSwaggerSpec = ({ security, paths, definitions = securityDefinitions }) => ({
    swagger: '2.0',
    info: { title: 'Auth API', version: '1.0' },
    host: 'example.com',
    ...(security !== undefined && { security }),
    securityDefinitions: definitions,
    paths: buildPaths(paths)
  });

  it('allows explicit Swagger OAuth URLs while protecting generated placeholders', () => {
    const spec = buildSwaggerSpec({
      security: [{ oauth: [] }],
      paths: { '/orders': undefined },
      definitions: { oauth: { ...securityDefinitions.oauth, tokenUrl: '{{ordersUrl}}' } }
    });
    const collection = parseSwagger2Collection(spec, { baseUrlVariable: 'ordersUrl' });
    expect(collection.root.request.auth.oauth2.accessTokenUrl).toBe('{{ordersUrl}}');
    expect(() => parseSwagger2Collection(spec, { baseUrlVariable: 'oauth_refresh_url' })).toThrow(/conflicts with an auth variable/);
  });

  it('rejects a base URL variable used by collection auth or an operation override', () => {
    const spec = buildSwaggerSpec({ security: [{ basicAuth: [] }], paths: { '/orders': [{ apiKeyHeader: [] }] } });
    expect(() => parseSwagger2Collection(spec, { baseUrlVariable: 'username' })).toThrow(/conflicts with an auth variable/);
    expect(() => parseSwagger2Collection(spec, { baseUrlVariable: 'apiKey' })).toThrow(/conflicts with an auth variable/);
  });

  const mixedSpec = buildSwaggerSpec({
    security: [{ apiKeyHeader: [] }],
    paths: {
      '/declared': [{ apiKeyHeader: [] }],
      '/global': undefined,
      '/basic': [{ basicAuth: [] }],
      '/public': []
    }
  });

  it.each(['request', undefined, 'Collection', true])('leaves the output unchanged when authPlacement is %p', (authPlacement) => {
    const collection = openApiToBruno(mixedSpec, { authPlacement });

    expect(collection).toEqual(openApiToBruno(mixedSpec));
    expect(authModes(collection)).toEqual({ '/declared': 'apikey', '/global': 'inherit', '/basic': 'basic', '/public': 'none' });
  });

  it('puts the global scheme on the collection and lets operations with that scheme inherit it', () => {
    const collection = placed(mixedSpec);

    expect(collection.root.request.auth).toMatchObject({ mode: 'apikey', apikey: { key: 'X-API-Key', value: '{{apiKey}}', placement: 'header' } });
    expect(authModes(collection)).toEqual({ '/declared': 'inherit', '/global': 'inherit', '/basic': 'basic', '/public': 'none' });
    expect(requestAt(collection, '/declared').headers).toEqual([]);
    expect(requestAt(collection, '/basic').auth.basic).toEqual({ username: '{{username}}', password: '{{password}}' });
  });

  it('promotes the scheme every secured operation shares when the spec has no global security', () => {
    const collection = placed(buildSwaggerSpec({
      paths: {
        '/orders': [{ basicAuth: [] }],
        '/invoices': [{ basicAuth: [] }, { apiKeyHeader: [] }],
        '/health': undefined,
        '/status': [],
        '/catalog': [{}],
        '/products': [{}, { basicAuth: [] }]
      }
    }));

    expect(collection.root.request.auth.mode).toBe('basic');
    expect(authModes(collection)).toEqual({
      '/orders': 'inherit',
      '/invoices': 'inherit',
      '/health': 'none',
      '/status': 'none',
      '/catalog': 'none',
      '/products': 'inherit'
    });
  });

  it('keeps explicit auth and promotes nothing when secured operations use different schemes', () => {
    const collection = placed(buildSwaggerSpec({ paths: { '/orders': [{ basicAuth: [] }], '/search': [{ apiKeyQuery: [] }], '/health': undefined } }));

    expect(collection.root.request.auth.mode).toBe('none');
    expect(authModes(collection)).toEqual({ '/orders': 'basic', '/search': 'apikey', '/health': 'inherit' });
    expect(requestAt(collection, '/search').params.map((param) => param.name)).toEqual(['api_key']);
  });

  it('adds no api key query param to operations that inherit the collection scheme', () => {
    const collection = placed(buildSwaggerSpec({ security: [{ apiKeyQuery: [] }], paths: { '/search': [{ apiKeyQuery: [] }] } }));

    expect(collection.root.request.auth).toMatchObject({ mode: 'apikey', apikey: { key: 'api_key', placement: 'queryparams' } });
    expect(requestAt(collection, '/search').auth.mode).toBe('inherit');
    expect(requestAt(collection, '/search').params).toEqual([]);
  });

  it('uses the first global scheme that is defined and ignores references to undefined schemes', () => {
    const withFallback = placed(buildSwaggerSpec({ security: [{ missing: [] }, { basicAuth: [] }], paths: { '/orders': [{ basicAuth: [] }] } }));
    expect(withFallback.root.request.auth.mode).toBe('basic');
    expect(authModes(withFallback)).toEqual({ '/orders': 'inherit' });

    const undefinedOnly = placed(buildSwaggerSpec({ paths: { '/orders': [{ missing: [] }], '/items': [{ toString: [] }] } }));
    expect(undefinedOnly.root.request.auth.mode).toBe('none');
    expect(authModes(undefinedOnly)).toEqual({ '/orders': 'inherit', '/items': 'inherit' });
  });

  it('never gives a definition named "undefined" to operations that name no scheme', () => {
    const spec = buildSwaggerSpec({ paths: { '/plain': undefined, '/anonymous': [{}] }, definitions: { undefined: { type: 'basic' } } });

    expect(authModes(openApiToBruno(spec))).toEqual({ '/plain': 'inherit', '/anonymous': 'none' });
    expect(authModes(placed(spec))).toEqual({ '/plain': 'inherit', '/anonymous': 'none' });
  });

  it('gives no auth only to operations whose every requirement allows anonymous access', () => {
    const spec = buildSwaggerSpec({
      security: [{ basicAuth: [] }],
      paths: { '/catalog': [{}], '/featured': [{}, {}], '/products': [{}, { basicAuth: [] }], '/orders': [{ basicAuth: [] }, {}] }
    });

    expect(authModes(openApiToBruno(spec))).toEqual({ '/catalog': 'none', '/featured': 'none', '/products': 'inherit', '/orders': 'basic' });
    expect(authModes(placed(spec))).toEqual({ '/catalog': 'none', '/featured': 'none', '/products': 'inherit', '/orders': 'inherit' });
  });

  it('treats only an empty list or empty requirements as needing no auth', () => {
    const spec = buildSwaggerSpec({
      security: [{ basicAuth: [] }],
      paths: { '/null': [null], '/string': ['basicAuth'], '/nested': [[]], '/proto': JSON.parse('[{ "__proto__": [] }]') }
    });
    const expected = { '/null': 'inherit', '/string': 'inherit', '/nested': 'inherit', '/proto': 'inherit' };

    expect(authModes(openApiToBruno(spec))).toEqual(expected);
    expect(authModes(placed(spec))).toEqual(expected);
  });

  it('lets an oauth2 operation inherit the collection scheme only when it requests the same scopes', () => {
    const spec = buildSwaggerSpec({
      security: [{ oauth: ['read', 'write'] }],
      paths: { '/orders': [{ oauth: ['read'] }], '/invoices': [{ oauth: ['write', 'read'] }], '/payments': [{ oauth: [] }], '/items': undefined }
    });
    const collection = placed(spec);

    expect(collection.root.request.auth).toMatchObject({ mode: 'oauth2', oauth2: { grantType: 'client_credentials', scope: 'read write' } });
    expect(authModes(collection)).toEqual({ '/orders': 'oauth2', '/invoices': 'inherit', '/payments': 'inherit', '/items': 'inherit' });
    expect(requestAt(collection, '/orders').auth).toEqual(requestAt(openApiToBruno(spec), '/orders').auth);
    expect(requestAt(collection, '/orders').auth.oauth2.scope).toBe('read');
  });

  it('keeps the requested scopes of an operation when the promoted scheme has more', () => {
    const collection = placed(buildSwaggerSpec({ paths: { '/orders': [{ oauth: ['read'] }], '/invoices': [{ oauth: ['read', 'write'] }] } }));

    expect(collection.root.request.auth).toMatchObject({ mode: 'oauth2', oauth2: { scope: 'read write' } });
    expect(authModes(collection)).toEqual({ '/orders': 'oauth2', '/invoices': 'inherit' });
    expect(requestAt(collection, '/orders').auth.oauth2.scope).toBe('read');
  });

  it('promotes no scheme that no operation would inherit', () => {
    const spec = buildSwaggerSpec({ paths: { '/orders': [{ oauth: ['read'] }], '/health': undefined } });
    const collection = placed(spec);

    expect(collection.root.request.auth.mode).toBe('none');
    expect(authModes(collection)).toEqual({ '/orders': 'oauth2', '/health': 'inherit' });
    expect(requestAt(collection, '/orders').auth).toEqual(requestAt(openApiToBruno(spec), '/orders').auth);
  });

  it('applies to folders and requests when grouping by path', () => {
    const collection = placed(buildSwaggerSpec({ security: [{ basicAuth: [] }], paths: { '/orders/{id}': [{ basicAuth: [] }], '/orders/{id}/items': [] } }), { groupBy: 'path' });

    const folders = foldersIn(collection.items);
    expect(folders.length).toBeGreaterThan(0);
    expect(folders.map((folder) => folder.root.request.auth.mode)).toEqual(folders.map(() => 'inherit'));
    expect(authModes(collection)).toEqual({ '/orders/:id': 'inherit', '/orders/:id/items': 'none' });
  });
});
