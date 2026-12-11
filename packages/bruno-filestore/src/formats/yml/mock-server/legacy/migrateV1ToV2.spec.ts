// TODO(remove in next major): legacy mock server v1 migration.
import Ajv from 'ajv';
import * as YAML from 'yaml';
import parseMockServer from '../parseMockServer';
import stringifyMockServer from '../stringifyMockServer';
import mockServerSchema from '../schema/mockserver-v2.0.0.json';
import parseMockServerV1 from './parseMockServerV1';
import type { BrunoHttpMockRoute } from '../types';

const validateMockServerFile = new Ajv({ allErrors: true, strict: false, validateFormats: false }).compile(mockServerSchema);

// v1 accepted these aliases verbatim; v2 normalizes them, which the matcher treats identically.
const OPERATOR_ALIASES: Record<string, string> = { regex: 'matches', not_equals: 'notEquals' };

const withoutUids = (value: any): any => {
  if (Array.isArray(value)) {
    return value.map(withoutUids);
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).filter(([key]) => key !== 'uid').map(([key, entry]) => [key, withoutUids(entry)]));
  }
  return value;
};

// Every shape the v1 writer (v4.2.0–v4.4.0) produced, plus hand-edited variants the v1 parser tolerated.
const V1_FIXTURES: Record<string, string> = {
  'full collection-backed server': `
info:
  name: Dog API Mock
  type: mock

mock:
  port: 4001
  delay: 250
  source:
    type: collection
    path: /Users/x/collections/dog-api

routes:
  - name: Get user 200
    description: Returns a user
    request:
      method: GET
      url: /users/:id
      headers:
        - name: X-Client
          value: bruno
        - name: X-Disabled
          value: "1"
          disabled: true
      params:
        - name: id
          value: "1"
          type: path
      body:
        type: json
        data: '{"filter": true}'
    response:
      status: 200
      statusText: OK
      headers:
        - name: Content-Type
          value: application/json
      body:
        type: json
        data: |-
          {
            "id": 1,
            "name": "rex: 'good' dog"
          }
    rules:
      operator: AND
      conditions:
        - target: header
          key: Authorization
          operator: equals
          value: token
    copiedFrom:
      example: Success
      requestPath: /Users/x/collections/dog-api/get-user.yml
`,
  'spec-generated routes': `
info:
  name: Users API Mock
  type: mock
mock:
  port: 4002
  source:
    type: spec
    path: /Users/x/workspace/specs/users.yaml
routes:
  - name: Get user by id
    description: Fetch a single user
    request:
      method: GET
      url: /users/:id
    response:
      status: 200
      statusText: OK
      headers:
        - name: Content-Type
          value: application/json
      body:
        type: json
        data: '{"id": "3fa85f64"}'
    copiedFrom:
      requestPath: openapi-spec
  - name: Get user by id (404 Not Found)
    request:
      method: GET
      url: /users/:id
    response:
      status: 404
      statusText: OK
      body:
        type: json
        data: '{}'
    copiedFrom:
      requestPath: openapi-spec
`,
  'manual server with unusable sources': `
info:
  name: Manual
mock:
  port: "4005"
  delay: 0
  source:
    type: manual
    path: /somewhere
routes: []
`,
  'source without a path': `
info:
  name: No Path
mock:
  source:
    type: collection
`,
  'every operator, OR rules and edge-case conditions': `
info:
  name: Rules
mock:
  port: 4006
routes:
  - name: Rules route
    request:
      method: POST
      url: /rules
    response:
      status: 200
      body:
        type: text
        data: ok
    rules:
      operator: OR
      conditions:
        - { target: header, key: x-a, operator: equals, value: a }
        - { target: header, key: x-b, operator: not_equals, value: b }
        - { target: query, key: q, operator: regex, value: "^ab+" }
        - { target: query, key: page, operator: gt, value: "2" }
        - { target: body, key: $.items, operator: isArray, value: "" }
        - { target: body, key: $.name, operator: isNotEmpty, value: "" }
        - { target: path, key: id, operator: in, value: "1,2,3" }
        - { target: path, key: id, operator: between, value: "1,9" }
        - { target: "", key: orphan, operator: equals, value: x }
        - { target: header, key: x-num, operator: equals, value: 10 }
        - { target: header, key: x-none, operator: isNull }
`,
  'unknown rules operator falls back to AND': `
info:
  name: Unknown Op
routes:
  - name: r
    rules:
      operator: XOR
      conditions:
        - { target: header, key: a, operator: equals, value: b }
`,
  'copiedFrom with only an example or only a path': `
info:
  name: Partial Origins
routes:
  - name: Only example
    copiedFrom:
      example: Lonely
  - name: Only path
    copiedFrom:
      requestPath: /Users/x/collections/dog-api/list.yml
`,
  'body types beyond json': `
info:
  name: Bodies
routes:
  - name: Form in, html out
    request:
      method: POST
      url: /form
      body:
        type: form-urlencoded
        data:
          - name: a
            value: "1"
    response:
      status: 200
      body:
        type: html
        data: <p>ok</p>
  - name: Multipart in, xml out
    request:
      method: POST
      url: /upload
      body:
        type: multipart-form
        data:
          - name: file
            type: file
            value:
              - /tmp/a.png
    response:
      status: 201
      statusText: Created
      body:
        type: xml
        data: <ok/>
`,
  'routes with missing blocks': `
info:
  name: Bare
routes:
  - name: Bare route
  - {}
`
};

const fixtureEntries = Object.entries(V1_FIXTURES);

describe('migrateV1ToV2', () => {
  it.each(fixtureEntries)('%s loads exactly like the v1 parser read it', (_label, content) => {
    const v1 = parseMockServerV1(content);
    const v2 = parseMockServer(content);

    expect(v2.legacyFormat).toBe(true);
    expect(v2.name).toBe(v1.name);
    expect(v2.port).toBe(v1.port);
    expect(v2.delay).toBe(v1.delay);
    expect(v2.source).toEqual(v1.source);
    expect(v2.routes).toHaveLength(v1.routes.length);

    v1.routes.forEach((v1Route: any, index: number) => {
      const v2Route = v2.routes[index] as BrunoHttpMockRoute;
      const v1Rules = {
        ...v1Route.rules,
        conditions: v1Route.rules.conditions.map((condition: any) => ({
          ...condition,
          operator: OPERATOR_ALIASES[condition.operator] || condition.operator
        }))
      };

      expect(v2Route.name).toBe(v1Route.name);
      expect(v2Route.description).toBe(v1Route.description);
      expect(withoutUids(v2Route.request)).toEqual(withoutUids(v1Route.request));
      expect(withoutUids(v2Route.response)).toEqual(withoutUids(v1Route.response));
      expect(v2Route.rules).toEqual(v1Rules);

      const { exampleName, requestPathname } = v1Route.copiedFrom || {};
      if (requestPathname && requestPathname !== 'openapi-spec') {
        expect(v2Route.origin).toEqual({
          type: 'opencollection',
          request: requestPathname,
          ...(exampleName ? { example: exampleName } : {})
        });
      } else {
        expect(v2Route.origin).toBeUndefined();
      }
    });
  });

  it.each(fixtureEntries)('%s is written back as a schema-valid v2 file', (_label, content) => {
    const written = stringifyMockServer(parseMockServer(content));
    const valid = validateMockServerFile(YAML.parse(written));

    expect(validateMockServerFile.errors).toBeNull();
    expect(valid).toBe(true);
    expect(written.startsWith('mockserver: 2.0.0\n')).toBe(true);
  });

  it.each(fixtureEntries)('%s keeps its data through a second save', (_label, content) => {
    const { legacyFormat, ...firstRead } = parseMockServer(content);
    const reread = parseMockServer(stringifyMockServer(firstRead));
    const firstReadRoutes = firstRead.routes.map((route) => {
      const httpRoute = route as BrunoHttpMockRoute;
      // The writer leaves out conditions without a target; the matcher ignores them too, so selection is
      // unchanged (proved in bruno-mock-server/tests/mock-rule-matcher.test.js).
      return { ...httpRoute, rules: { ...httpRoute.rules, conditions: httpRoute.rules.conditions.filter((condition) => condition.target) } };
    });

    expect(legacyFormat).toBe(true);
    expect(reread.legacyFormat).toBeUndefined();
    expect(withoutUids({ ...reread, port: reread.port ?? 4000 })).toEqual(withoutUids({
      ...firstRead,
      port: firstRead.port ?? 4000,
      routes: firstReadRoutes
    }));
  });

  it('converts v1 operator names to the v2 names with the same matching (not_equals stays a text comparison)', () => {
    const [route] = parseMockServer(`
mock:
  port: 4000
routes:
  - name: Rules
    rules:
      conditions:
        - { target: query, key: q, operator: not_equals, value: "1" }
        - { target: header, key: x-a, operator: regex, value: ^a }
`).routes as BrunoHttpMockRoute[];

    expect(route.rules.conditions.map((condition) => condition.operator)).toEqual(['notEquals', 'matches']);
  });

  it('keeps port, delay and source from `config` when a v1 file has no `mock` block', () => {
    const mockServer = parseMockServer(`
config:
  port: 4300
  delay: 50
  source: { type: collection, path: ./pets }
routes:
  - name: Pets
    request: { method: GET, url: /pets }
`);

    expect(mockServer.legacyFormat).toBe(true);
    expect(mockServer.port).toBe(4300);
    expect(mockServer.delay).toBe(50);
    expect(mockServer.source).toEqual({ type: 'collection', path: './pets' });
  });

  it('prefers `mock` over `config` when a v1 file has both', () => {
    const mockServer = parseMockServer('mock:\n  port: 4100\nconfig:\n  port: 4300\nroutes:\n  - name: Pets\n');

    expect(mockServer.port).toBe(4100);
  });

  it.each([
    ['an info-only file', 'info:\n  name: Tiny Mock\n'],
    ['an empty object', '{}\n']
  ])('reads %s (never written by v1, which always wrote `mock:`) as v2 with the values v1 gave it', (_label, content) => {
    const v1 = parseMockServerV1(content);
    const v2 = parseMockServer(content);

    expect(v2.legacyFormat).toBeUndefined();
    expect({ name: v2.name, port: v2.port, delay: v2.delay, source: v2.source, routes: v2.routes })
      .toEqual({ name: v1.name, port: v1.port, delay: v1.delay, source: v1.source, routes: v1.routes });
  });
});
