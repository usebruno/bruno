jest.mock('utils/common', () => {
  let counter = 0;

  return {
    uuid: () => {
      counter += 1;
      return `mock-uid-${counter}`;
    }
  };
});

import {
  buildDemoRequestFromRules,
  cloneMockResponseRecord,
  buildMockRouteTable,
  copyExampleToMockResponse,
  countMockRoutes,
  getMockResponseDescriptionError,
  getUnsupportedMockResponseLabel,
  getMockResponseNameError,
  getMockResponseNameInputError,
  getMockRoutePathParamNames,
  isMockResponseNameTaken,
  isUnsupportedMockResponse,
  MOCK_RESPONSE_DESCRIPTION_MAX_LENGTH,
  MOCK_RESPONSE_NAME_MAX_LENGTH,
  resolveMockResponseCollection,
  resolveMockResponseEditorCollection,
  syncMockResponsesFromExamples,
  syncMockResponsesFromSpec
} from './mock-responses';

describe('mock-responses', () => {
  it('clones mock responses with new uids and a copy name', () => {
    const source = {
      uid: 'response-1',
      name: 'List products',
      request: {
        url: '/products',
        method: 'GET',
        headers: [{ uid: 'header-1', name: 'Accept', value: 'application/json' }],
        params: [{ uid: 'param-1', name: 'category', value: 'books' }]
      },
      response: {
        status: 200,
        headers: [{ uid: 'header-2', name: 'Content-Type', value: 'application/json' }],
        body: { type: 'json', content: '[]' }
      },
      rules: {
        operator: 'AND',
        conditions: [{ uid: 'rule-1', type: 'header', key: 'Authorization', operator: 'equals', value: 'token' }]
      }
    };

    const cloned = cloneMockResponseRecord(source);

    expect(cloned.uid).not.toBe(source.uid);
    expect(cloned.name).toBe('List products copy');
    expect(cloned.request.headers[0].uid).not.toBe('header-1');
    expect(cloned.request.params[0].uid).not.toBe('param-1');
    expect(cloned.response.headers[0].uid).not.toBe('header-2');
    expect(cloned.rules.conditions[0].uid).not.toBe('rule-1');
  });

  it('uses a custom clone name when provided', () => {
    const cloned = cloneMockResponseRecord({ uid: 'response-1', name: 'Users' }, { name: 'Users duplicate' });
    expect(cloned.name).toBe('Users duplicate');
  });
});

describe('resolveMockResponseCollection', () => {
  const collections = [
    { uid: 'collection-1', name: 'Shop' },
    { uid: 'scratch-1', name: 'Scratch', environments: [{ uid: 'env-1', variables: [] }] }
  ];

  it('prefers the provided collection', () => {
    const collection = { uid: 'collection-1', name: 'Shop' };
    expect(resolveMockResponseCollection({
      collection,
      instance: { collectionUid: 'other' },
      collections
    })).toBe(collection);
  });

  it('falls back to the mock server collection uid', () => {
    expect(resolveMockResponseCollection({
      collection: null,
      instance: { collectionUid: 'collection-1' },
      collections
    })).toEqual(collections[0]);
  });

  it('falls back to the workspace scratch collection for spec mock servers', () => {
    expect(resolveMockResponseCollection({
      collection: null,
      instance: { sourceType: 'spec' },
      collections,
      activeWorkspace: { scratchCollectionUid: 'scratch-1' }
    })).toEqual(collections[1]);
  });
});

describe('resolveMockResponseEditorCollection', () => {
  it('merges global and collection environment context for variable resolution', () => {
    const enriched = resolveMockResponseEditorCollection({
      collection: {
        uid: 'collection-1',
        name: 'Shop',
        activeEnvironmentUid: 'env-1',
        environments: [{
          uid: 'env-1',
          variables: [{ uid: 'var-1', name: 'baseUrl', value: 'https://api.example.com', enabled: true }]
        }]
      },
      globalEnvironments: [{
        uid: 'global-env-1',
        variables: [{ uid: 'global-var-1', name: 'token', value: 'abc', enabled: true }]
      }],
      activeGlobalEnvironmentUid: 'global-env-1',
      activeWorkspace: {
        processEnvVariables: { NODE_ENV: 'test' }
      }
    });

    expect(enriched.globalEnvironmentVariables).toEqual({ token: 'abc' });
    expect(enriched.workspaceProcessEnvVariables).toEqual({ NODE_ENV: 'test' });
    expect(enriched.environments[0].variables[0].value).toBe('https://api.example.com');
  });

  describe('getMockResponseNameError', () => {
    it('flags empty and whitespace-only names', () => {
      expect(getMockResponseNameError('')).toBe('Name cannot be empty.');
      expect(getMockResponseNameError('   ')).toBe('Name cannot be empty.');
      expect(getMockResponseNameError(null)).toBe('Name cannot be empty.');
      expect(getMockResponseNameError(undefined)).toBe('Name cannot be empty.');
    });

    it('flags names longer than the max length after trimming', () => {
      const overflow = 'a'.repeat(MOCK_RESPONSE_NAME_MAX_LENGTH + 1);
      expect(getMockResponseNameError(overflow)).toBe('Name cannot exceed 255 characters.');
    });

    it('rejects Bruno-disallowed special characters', () => {
      expect(getMockResponseNameError('bad/name'))
        .toBe('Special characters aren\'t allowed in the name. Invalid character \'/\'.');
      expect(getMockResponseNameError('what?'))
        .toBe('Special characters aren\'t allowed in the name. Invalid character \'?\'.');
    });

    it('rejects Windows reserved device names', () => {
      expect(getMockResponseNameError('CON')).toBe('Name cannot be a reserved device name.');
      expect(getMockResponseNameError('com1')).toBe('Name cannot be a reserved device name.');
    });

    it('accepts names within bounds', () => {
      expect(getMockResponseNameError('Order 200')).toBeNull();
      expect(getMockResponseNameError('#$$@##$#@')).toBeNull();
      expect(getMockResponseNameError('a'.repeat(MOCK_RESPONSE_NAME_MAX_LENGTH))).toBeNull();
      // trailing spaces are ignored — they get trimmed on save
      expect(getMockResponseNameError('Order 200   ')).toBeNull();
    });

    it('measures the trimmed length, not the raw length', () => {
      const paddedAtLimit = `   ${'a'.repeat(MOCK_RESPONSE_NAME_MAX_LENGTH)}   `;
      const paddedOverLimit = `   ${'a'.repeat(MOCK_RESPONSE_NAME_MAX_LENGTH + 1)}   `;
      expect(getMockResponseNameError(paddedAtLimit)).toBeNull();
      expect(getMockResponseNameError(paddedOverLimit)).toBe('Name cannot exceed 255 characters.');
    });
  });

  describe('getMockResponseNameInputError', () => {
    it('stays quiet for empty and whitespace-only values so the input does not flash while typing', () => {
      expect(getMockResponseNameInputError('')).toBeNull();
      expect(getMockResponseNameInputError('   ')).toBeNull();
      expect(getMockResponseNameInputError(null)).toBeNull();
    });

    it('still surfaces character, length and reserved-name violations', () => {
      expect(getMockResponseNameInputError('bad/name'))
        .toBe('Special characters aren\'t allowed in the name. Invalid character \'/\'.');
      expect(getMockResponseNameInputError('a'.repeat(MOCK_RESPONSE_NAME_MAX_LENGTH + 1)))
        .toBe('Name cannot exceed 255 characters.');
      expect(getMockResponseNameInputError('CON')).toBe('Name cannot be a reserved device name.');
    });
  });

  describe('getMockResponseDescriptionError', () => {
    it('flags descriptions longer than the max length after trimming', () => {
      const overflow = 'a'.repeat(MOCK_RESPONSE_DESCRIPTION_MAX_LENGTH + 1);
      expect(getMockResponseDescriptionError(overflow))
        .toBe(`Description must be ${MOCK_RESPONSE_DESCRIPTION_MAX_LENGTH} characters or less`);
    });

    it('accepts empty and in-bounds descriptions', () => {
      expect(getMockResponseDescriptionError('')).toBeNull();
      expect(getMockResponseDescriptionError(null)).toBeNull();
      expect(getMockResponseDescriptionError('a'.repeat(MOCK_RESPONSE_DESCRIPTION_MAX_LENGTH))).toBeNull();
    });
  });

  describe('isMockResponseNameTaken', () => {
    const responses = [
      { uid: 'r-1', name: 'Success' },
      { uid: 'r-2', name: '  Not Found  ' }
    ];

    it('detects duplicates case-insensitively and ignores surrounding whitespace', () => {
      expect(isMockResponseNameTaken(responses, 'success')).toBe(true);
      expect(isMockResponseNameTaken(responses, 'SUCCESS')).toBe(true);
      expect(isMockResponseNameTaken(responses, '  Success  ')).toBe(true);
      expect(isMockResponseNameTaken(responses, 'not found')).toBe(true);
    });

    it('excludes the record being renamed', () => {
      expect(isMockResponseNameTaken(responses, 'success', 'r-1')).toBe(false);
    });

    it('returns false for empty or missing names', () => {
      expect(isMockResponseNameTaken(responses, '')).toBe(false);
      expect(isMockResponseNameTaken(responses, '   ')).toBe(false);
      expect(isMockResponseNameTaken(responses, null)).toBe(false);
    });

    it('handles an empty response list', () => {
      expect(isMockResponseNameTaken([], 'anything')).toBe(false);
      expect(isMockResponseNameTaken(undefined, 'anything')).toBe(false);
    });
  });
});

describe('buildDemoRequestFromRules', () => {
  const request = { url: '{{baseUrl}}/users/:id', method: 'get' };

  it('derives headers, params and a json body from the rules', () => {
    const demo = buildDemoRequestFromRules(request, {
      operator: 'AND',
      conditions: [
        { target: 'header', key: 'Authorization', operator: 'equals', value: 'token' },
        { target: 'query', key: 'page', operator: 'contains', value: '2' },
        { target: 'body', key: '$.user.type', operator: 'equals', value: 'admin' },
        { target: 'body', key: 'user.plan', operator: 'equals', value: 'pro' }
      ]
    });

    expect(demo.url).toBe('/users/:id');
    expect(demo.method).toBe('GET');
    expect(demo.headers).toEqual([{ name: 'Authorization', value: 'token', enabled: true }]);
    expect(demo.params).toEqual([{ name: 'page', value: '2', type: 'query', enabled: true }]);
    expect(JSON.parse(demo.body.content)).toEqual({ user: { type: 'admin', plan: 'pro' } });
    expect(demo.body.mode).toBe('json');
  });

  it('generates a sample that satisfies matches patterns instead of echoing them', () => {
    const patterns = [
      '^\\d+$',
      '^user-\\d{3}$',
      '^(cat|dog)s?$',
      '^[a-f0-9]{4}$',
      'v\\d+\\.\\d+'
    ];

    patterns.forEach((pattern) => {
      const demo = buildDemoRequestFromRules(request, {
        operator: 'AND',
        conditions: [{ target: 'header', key: 'X-Match', operator: 'matches', value: pattern }]
      });

      expect(new RegExp(pattern).test(demo.headers[0].value)).toBe(true);
    });
  });

  it('falls back to the raw value for unsatisfiable matches patterns', () => {
    const demo = buildDemoRequestFromRules(request, {
      operator: 'AND',
      conditions: [
        { target: 'header', key: 'X-Bad', operator: 'matches', value: '(' },
        { target: 'query', key: 'plain', operator: 'matches', value: 'literal' }
      ]
    });

    expect(demo.headers[0].value).toBe('(');
    expect(demo.params[0].value).toBe('literal');
    expect(new RegExp('literal').test(demo.params[0].value)).toBe(true);
  });

  it('uses an empty sample for not_equals and neq, and skips keyless conditions', () => {
    const demo = buildDemoRequestFromRules(request, {
      operator: 'OR',
      conditions: [
        { target: 'header', key: 'X-Env', operator: 'not_equals', value: 'prod' },
        { target: 'header', key: 'X-Neq', operator: 'neq', value: 'prod' },
        { target: 'query', key: '', operator: 'equals', value: 'ignored' }
      ]
    });

    expect(demo.headers).toEqual([
      { name: 'X-Env', value: '', enabled: true },
      { name: 'X-Neq', value: '', enabled: true }
    ]);
    expect(demo.params).toEqual([]);
    expect(demo.body).toBeNull();
  });

  it('builds samples for assertion operators and omits keys that must be absent', () => {
    const demo = buildDemoRequestFromRules(request, {
      operator: 'AND',
      conditions: [
        { target: 'header', key: 'X-Min', operator: 'gt', value: '10' },
        { target: 'header', key: 'X-Gone', operator: 'isUndefined', value: 'nope' },
        { target: 'query', key: 'status', operator: 'in', value: 'active, paused' },
        { target: 'query', key: 'missing', operator: 'isNull', value: '' },
        { target: 'body', key: '$.count', operator: 'isNumber', value: '' },
        { target: 'body', key: '$.note', operator: 'isNull', value: 'x' },
        { target: 'body', key: '$.ghost', operator: 'isUndefined', value: '' }
      ]
    });

    expect(demo.headers).toEqual([{ name: 'X-Min', value: '11', enabled: true }]);
    expect(demo.params).toEqual([
      { name: 'status', value: 'active', type: 'query', enabled: true },
      { name: 'missing', value: 'null', type: 'query', enabled: true }
    ]);
    expect(demo.body.json).toEqual({ count: 1, note: null });
  });

  it('builds arrays for indexed body keys', () => {
    const demo = buildDemoRequestFromRules(request, {
      operator: 'AND',
      conditions: [
        { target: 'body', key: '$.items[0].id', operator: 'eq', value: '7' },
        { target: 'body', key: '$.items[0].tags[1]', operator: 'eq', value: 'b' }
      ]
    });

    expect(demo.body.json).toEqual({ items: [{ id: '7', tags: [null, 'b'] }] });
    expect(demo.body.content).toContain('"items": [');
  });

  it('leaves out body keys with an array index too large to build', () => {
    const demo = buildDemoRequestFromRules(request, {
      operator: 'AND',
      conditions: [
        { target: 'body', key: '$.items[100000000].id', operator: 'eq', value: '7' },
        { target: 'body', key: '$.name', operator: 'eq', value: 'a' }
      ]
    });

    expect(demo.body.json).toEqual({ name: 'a' });
  });

  it('caps the array slots of nested indexes across the whole body', () => {
    const demo = buildDemoRequestFromRules(request, {
      operator: 'AND',
      conditions: [{ target: 'body', key: `$${'.a[999]'.repeat(100)}.id`, operator: 'eq', value: '7' }]
    });

    expect(demo.body.content.length).toBeLessThan(100000);
  });

  it('keeps dot numeric and noncanonical index keys as object keys', () => {
    const demo = buildDemoRequestFromRules(request, {
      operator: 'AND',
      conditions: [
        { target: 'body', key: '$.2026.name', operator: 'eq', value: 'x' },
        { target: 'body', key: '$.items[01].id', operator: 'eq', value: '7' }
      ]
    });

    expect(demo.body.json).toEqual({ 2026: { name: 'x' }, items: { '01': { id: '7' } } });
  });

  it('keeps no trace of a rule dropped partway and leaves its slots to the next rule', () => {
    const demo = buildDemoRequestFromRules(request, {
      operator: 'OR',
      conditions: [
        { target: 'body', key: '$.a[0].b[5000].c', operator: 'eq', value: 'x' },
        { target: 'body', key: '$.good[999].id', operator: 'eq', value: 'y' }
      ]
    });

    expect(demo.body.json).not.toHaveProperty('a');
    expect(demo.body.json.good[999]).toEqual({ id: 'y' });
  });

  it('writes numeric dot keys into an existing array', () => {
    const demo = buildDemoRequestFromRules(request, {
      operator: 'AND',
      conditions: [
        { target: 'body', key: '$.items', operator: 'isArray', value: '' },
        { target: 'body', key: '$.items.1.name', operator: 'eq', value: 'y' }
      ]
    });

    expect(demo.body.json).toEqual({ items: ['value', { name: 'y' }] });
  });

  it('uses a non-empty sample for a saved isNotNull rule', () => {
    const demo = buildDemoRequestFromRules(request, {
      operator: 'AND',
      conditions: [
        { target: 'header', key: 'X-Present', operator: 'isNotNull', value: '' }
      ]
    });

    expect(demo.headers).toEqual([{ name: 'X-Present', value: 'value', enabled: true }]);
  });

  it('picks samples that satisfy notContains and notIn', () => {
    const demo = buildDemoRequestFromRules(request, {
      operator: 'AND',
      conditions: [
        { target: 'header', key: 'X-A', operator: 'notContains', value: 'o' },
        { target: 'query', key: 'b', operator: 'notIn', value: 'other, sample' }
      ]
    });

    expect(demo.headers[0].value).not.toContain('o');
    expect(['other', 'sample']).not.toContain(demo.params[0].value);
  });

  it('excludes quoted notIn items from the sample', () => {
    const demo = buildDemoRequestFromRules(request, {
      operator: 'AND',
      conditions: [{ target: 'query', key: 'b', operator: 'notIn', value: '"other", "sample"' }]
    });

    expect(['other', 'sample', '"other"', '"sample"']).not.toContain(demo.params[0].value);
  });

  it('returns a bare request when there are no rules', () => {
    const demo = buildDemoRequestFromRules(request, { operator: 'AND', conditions: [] });

    expect(demo).toEqual({
      url: '/users/:id',
      method: 'GET',
      headers: [],
      params: [],
      pathParams: [],
      body: null
    });
  });

  it('fills path params from path rules', () => {
    const demo = buildDemoRequestFromRules({ url: '/todos/:id/items/:itemId', method: 'get' }, {
      operator: 'AND',
      conditions: [
        { target: 'path', key: 'id', operator: 'eq', value: '1' },
        { target: 'path', key: 'itemId', operator: 'eq', value: 'a b' }
      ]
    });

    expect(demo.url).toBe('/todos/1/items/a%20b');
    expect(demo.pathParams).toEqual([
      { name: 'id', value: '1' },
      { name: 'itemId', value: 'a b' }
    ]);
  });

  it('keeps the template segment for path params without a usable rule', () => {
    const demo = buildDemoRequestFromRules({ url: '/todos/:id/items/:itemId', method: 'get' }, {
      operator: 'AND',
      conditions: [
        { target: 'path', key: 'id', operator: 'isUndefined' },
        { target: 'path', key: 'other', operator: 'eq', value: '9' }
      ]
    });

    expect(demo.url).toBe('/todos/:id/items/:itemId');
    expect(demo.pathParams).toEqual([{ name: 'other', value: '9' }]);
  });
});

describe('getMockRoutePathParamNames', () => {
  it('lists the path params the mock server extracts from a route URL', () => {
    expect(getMockRoutePathParamNames('{{baseUrl}}/users/:userId/posts/{{postId}}?draft=true')).toEqual(['userId', 'postId']);
    expect(getMockRoutePathParamNames('http://localhost:4000/orgs/:id/members/:id')).toEqual(['id']);
  });

  it('returns no params for static or empty URLs', () => {
    expect(getMockRoutePathParamNames('/users/me')).toEqual([]);
    expect(getMockRoutePathParamNames('')).toEqual([]);
    expect(getMockRoutePathParamNames(undefined)).toEqual([]);
  });
});

describe('copyExampleToMockResponse', () => {
  const parentRequest = {
    pathname: '/collections/pets/get-pet.yml',
    request: { url: '{{baseUrl}}/pets/:id', method: 'get' }
  };
  const example = {
    name: 'Success',
    request: { url: '{{baseUrl}}/pets/:id', method: 'GET' },
    response: { status: 200, body: { type: 'json', content: '{"id": 1}' } }
  };

  it('records the request and example it was copied from as an opencollection origin', () => {
    expect(copyExampleToMockResponse(example, parentRequest).origin).toEqual({
      type: 'opencollection',
      request: '/collections/pets/get-pet.yml',
      example: 'Success'
    });
  });

  it('leaves the origin out when the parent request has no file', () => {
    expect(copyExampleToMockResponse(example, { ...parentRequest, pathname: undefined }).origin).toBeUndefined();
  });

  it('never replaces routes of a type it does not model when syncing', () => {
    const graphqlRoute = { uid: 'raw-1', name: 'Cart query', raw: { info: { name: 'Cart query', type: 'graphql' } } };
    const grpcRoute = { uid: 'raw-2', name: 'Get user', raw: { info: { name: 'Get user', type: 'grpc' } } };
    const rootExample = { ...example, name: 'Root', request: { url: '{{baseUrl}}/', method: 'GET' } };

    const synced = syncMockResponsesFromExamples(
      [graphqlRoute, grpcRoute],
      [{ item: { ...parentRequest, pathname: undefined }, example: rootExample }]
    );

    expect(synced.slice(0, 2)).toEqual([graphqlRoute, grpcRoute]);
    expect(synced).toHaveLength(3);
    expect(synced[2].request.url).toBe('/');
  });

  it('updates the response copied from the same example on re-sync instead of adding another', () => {
    const [first] = syncMockResponsesFromExamples([], [{ item: parentRequest, example }]);
    const existing = { ...first, uid: 'response-1', rules: { operator: 'OR', conditions: [{ target: 'query', key: 'a', operator: 'eq', value: '1' }] } };

    const changedExample = {
      ...example,
      request: { url: '{{baseUrl}}/pets/:petId', method: 'GET' },
      response: { status: 200, body: { type: 'json', content: '{"id": 2}' } }
    };
    const synced = syncMockResponsesFromExamples([existing], [{ item: parentRequest, example: changedExample }]);

    expect(synced).toHaveLength(1);
    expect(synced[0].uid).toBe('response-1');
    expect(synced[0].request.url).toBe('/pets/:petId');
    expect(synced[0].response.body.content).toBe('{"id": 2}');
    expect(synced[0].rules).toEqual(existing.rules);
  });

  it('keeps saved docs and other fields the example does not carry when a re-sync updates the body', () => {
    const [first] = syncMockResponsesFromExamples([], [{ item: parentRequest, example }]);
    const existing = { ...first, uid: 'response-1', docs: '# Pet lookup\nReturns one pet.' };

    const changedExample = { ...example, response: { status: 200, body: { type: 'json', content: '{"id": 2}' } } };
    const [synced] = syncMockResponsesFromExamples([existing], [{ item: parentRequest, example: changedExample }]);

    expect(synced.response.body.content).toBe('{"id": 2}');
    expect(synced.docs).toBe('# Pet lookup\nReturns one pet.');
    expect(synced.uid).toBe('response-1');
    expect(synced.origin).toEqual(first.origin);
  });

  it('keeps saved docs when a spec re-sync replaces the response', () => {
    const request = { method: 'GET', url: '/pets/:id' };
    const existing = { uid: 'response-1', name: 'Get pet', request, response: { status: 200, body: { type: 'json', content: '{"id": 1}' } }, docs: 'Hand-written notes' };
    const specResponse = { name: 'Get pet', request, response: { status: 200, body: { type: 'json', content: '{"id": 3}' } } };

    const [synced] = syncMockResponsesFromSpec([existing], [specResponse]);

    expect(synced.response.body.content).toBe('{"id": 3}');
    expect(synced.docs).toBe('Hand-written notes');
  });

  it('does not duplicate a migrated route whose origin has only a request path when its unnamed example re-syncs', () => {
    const unnamedExample = { ...example, name: '' };
    // What a v1 `copiedFrom: { requestPath }` (no example name) migrates to.
    const migrated = {
      ...copyExampleToMockResponse(unnamedExample, parentRequest),
      uid: 'migrated-1',
      name: 'Pet lookup',
      origin: { type: 'opencollection', request: parentRequest.pathname }
    };

    const synced = syncMockResponsesFromExamples([migrated], [{ item: parentRequest, example: unnamedExample }]);

    expect(synced).toHaveLength(1);
    expect(synced[0].uid).toBe('migrated-1');
  });
});

describe('buildMockRouteTable', () => {
  it('leaves out routes of a type the server does not serve', () => {
    const responses = [
      { uid: 'raw-1', name: 'Cart query', raw: { info: { type: 'graphql' } } },
      { uid: 'raw-2', name: 'Broken entry', raw: null },
      { uid: 'http-1', name: 'List pets', request: { method: 'GET', url: '/pets' }, response: { status: 200 }, rules: { conditions: [] } }
    ];

    expect(buildMockRouteTable(responses).map((route) => `${route.method} ${route.path}`)).toEqual(['GET /pets']);
    expect(countMockRoutes(responses)).toBe(1);
  });
});

describe('unsupported mock responses', () => {
  it('flags routes carried as raw, including null entries', () => {
    expect(isUnsupportedMockResponse({ raw: { info: { type: 'graphql' } } })).toBe(true);
    expect(isUnsupportedMockResponse({ raw: null })).toBe(true);
    expect(isUnsupportedMockResponse({ request: { method: 'GET', url: '/' } })).toBe(false);
  });

  it('labels them by their route type', () => {
    expect(getUnsupportedMockResponseLabel({ raw: { info: { type: 'grpc' } } })).toBe('grpc route · not supported in this version');
    expect(getUnsupportedMockResponseLabel({ raw: 'stray entry' })).toBe('Unknown route · not supported in this version');
  });

  it('labels a malformed http route as invalid, not as unsupported', () => {
    expect(getUnsupportedMockResponseLabel({ raw: { info: { type: 'http' }, http: 'broken' } })).toBe('Invalid http route · fix the file to edit it');
  });
});
