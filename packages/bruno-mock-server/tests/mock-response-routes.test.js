const fs = require('fs');
const os = require('os');
const path = require('path');
const { saveMockResponse, saveMockServer } = require('../src/mock-server-store');
const {
  buildRouteMapFromMockResponses,
  countRouteResponses,
  extractRoutePath,
  routeMapToRouteTable
} = require('../src/mock-response-routes');

describe('mock-response-routes', () => {
  let workspacePath;

  beforeEach(() => {
    workspacePath = fs.mkdtempSync(path.join(os.tmpdir(), 'bruno-mock-routes-'));
  });

  afterEach(() => {
    fs.rmSync(workspacePath, { recursive: true, force: true });
  });

  it('returns an empty route map for a missing mock server', () => {
    const routeMap = buildRouteMapFromMockResponses({
      mockServerUid: 'missing-server-uid',
      workspacePath
    });

    expect(routeMap.size).toBe(0);
  });

  it('propagates parse failures instead of treating them as an empty server', () => {
    const mocksDir = path.join(workspacePath, 'mocks');
    fs.mkdirSync(mocksDir, { recursive: true });
    const pathname = path.join(mocksDir, 'broken.yml');
    fs.writeFileSync(pathname, '- not\n- a mock server\n', 'utf8');

    const { getMockServerUid } = require('../src/mock-server-store');

    expect(() => buildRouteMapFromMockResponses({
      mockServerUid: getMockServerUid(pathname),
      workspacePath
    })).toThrow('Invalid mock server file');
  });

  it('keeps route types without a runtime out of the route map', () => {
    const mocksDir = path.join(workspacePath, 'mocks');
    fs.mkdirSync(mocksDir, { recursive: true });
    const pathname = path.join(mocksDir, 'mixed.yml');
    fs.writeFileSync(pathname, [
      'mockserver: "2.0.0"',
      'info:',
      '  name: Mixed',
      '  type: mock',
      'config:',
      '  port: 4001',
      'routes:',
      '  - info: { name: List users, type: http }',
      '    http:',
      '      request: { method: GET, url: /users }',
      '      response: { status: 200 }',
      '  - info: { name: Cart query, type: graphql }',
      '    graphql:',
      '      request: { url: /graphql, operationName: GetCart }',
      '      response: { status: 200 }',
      '  - ~',
      '  - just a string',
      ''
    ].join('\n'), 'utf8');

    const { getMockServerUid } = require('../src/mock-server-store');
    const routeMap = buildRouteMapFromMockResponses({ mockServerUid: getMockServerUid(pathname), workspacePath });

    expect([...routeMap.keys()]).toEqual(['GET /users']);
    expect(countRouteResponses(routeMap)).toBe(1);
  });

  it('extracts route paths from mock response urls', () => {
    expect(extractRoutePath('{{baseUrl}}/products')).toBe('/products');
    expect(extractRoutePath('{{baseUrl}}/breeds')).toBe('/breeds');
    expect(extractRoutePath('/users/:userId')).toBe('/users/:userId');
    expect(extractRoutePath('google.com/test')).toBe('/test');
    expect(extractRoutePath('https://api.example.com/v1/users')).toBe('/v1/users');
    expect(extractRoutePath('localhost:8080/api')).toBe('/api');
  });

  it('builds route table rows from stored mock responses', () => {
    const instance = saveMockServer(workspacePath, {
      name: 'Route Table Mock',
      port: 4001,
      sourceType: 'manual',
      globalDelay: 0
    });
    const location = {
      mockServerUid: instance.uid,
      workspacePath
    };

    saveMockResponse(location, {
      uid: 'response-1',
      name: 'List products',
      request: { url: '{{baseUrl}}/products', method: 'GET' },
      response: { status: 200, body: { type: 'json', content: '[]' } },
      rules: { operator: 'AND', conditions: [] }
    });

    saveMockResponse(location, {
      uid: 'response-2',
      name: 'Unauthorized login',
      request: { url: '/auth/login', method: 'POST' },
      response: { status: 401, body: { type: 'json', content: '{}' } },
      rules: { operator: 'AND', conditions: [{ target: 'header', key: 'Authorization', operator: 'equals', value: 'missing' }] }
    });

    saveMockResponse(location, {
      uid: 'response-3',
      name: 'Login success',
      request: { url: '/auth/login', method: 'POST' },
      response: { status: 200, body: { type: 'json', content: '{}' } },
      rules: { operator: 'AND', conditions: [] }
    });

    const routeMap = buildRouteMapFromMockResponses(location);
    const routes = routeMapToRouteTable(routeMap);

    expect(routeMap.size).toBe(2);
    expect(countRouteResponses(routeMap)).toBe(3);
    expect(routes).toEqual([
      {
        method: 'GET',
        path: '/products',
        responseCount: 1,
        responses: [
          { uid: 'response-1', name: 'List products', status: 200, sourceFile: 'mock-response' }
        ],
        defaultResponse: 'List products'
      },
      {
        method: 'POST',
        path: '/auth/login',
        responseCount: 2,
        responses: [
          { uid: 'response-2', name: 'Unauthorized login', status: 401, sourceFile: 'mock-response' },
          { uid: 'response-3', name: 'Login success', status: 200, sourceFile: 'mock-response' }
        ],
        defaultResponse: 'Unauthorized login'
      }
    ]);
  });
});
