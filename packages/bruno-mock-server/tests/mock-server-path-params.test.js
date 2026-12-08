const { findRouteMatches } = require('../src/mock-server');
const { evaluateRouteMatches } = require('../src/mock-rule-matcher');

const pathRule = (key, value) => ({
  operator: 'AND',
  conditions: [{ target: 'path', key, operator: 'eq', value }]
});

describe('findRouteMatches', () => {
  const todoExamples = [{ responseUid: 'todo' }];
  const routeMap = new Map([
    ['GET /todos/:id', todoExamples],
    ['GET /todos/:id/items/:itemId', [{ responseUid: 'item' }]],
    ['POST /todos/:id', [{ responseUid: 'post' }]]
  ]);

  it('returns the matched examples with the route params', () => {
    expect(findRouteMatches(routeMap, 'GET', '/todos/1')).toEqual([{ examples: todoExamples, params: { id: '1' } }]);
    expect(findRouteMatches(routeMap, 'GET', '/todos/1/items/2')[0].params).toEqual({ id: '1', itemId: '2' });
  });

  it('decodes param values and keeps malformed ones raw', () => {
    expect(findRouteMatches(routeMap, 'GET', '/todos/a%20b')[0].params).toEqual({ id: 'a b' });
    expect(findRouteMatches(routeMap, 'GET', '/todos/%E0%A4%A')[0].params).toEqual({ id: '%E0%A4%A' });
  });

  it('returns no matches when no route fits the method or shape', () => {
    expect(findRouteMatches(routeMap, 'DELETE', '/todos/1')).toEqual([]);
    expect(findRouteMatches(routeMap, 'GET', '/users/1')).toEqual([]);
  });

  it('prefers an exact route over a parameterized one', () => {
    const meExamples = [{ responseUid: 'me' }];
    const map = new Map([
      ['GET /users/:id', [{ responseUid: 'user' }]],
      ['GET /users/me', meExamples]
    ]);

    expect(findRouteMatches(map, 'GET', '/users/me')).toEqual([{ examples: meExamples, params: {} }]);
  });

  it('prefers the route with a static segment earliest, regardless of file order', () => {
    const map = new Map([
      ['GET /:resource/:id', [{ responseUid: 'generic' }]],
      ['GET /users/:id', [{ responseUid: 'user' }]],
      ['GET /:resource/42', [{ responseUid: 'answer' }]]
    ]);

    const matches = findRouteMatches(map, 'GET', '/users/42');
    expect(matches).toHaveLength(1);
    expect(matches[0].examples[0].responseUid).toBe('user');
  });

  it('returns every route of the same shape, each with its own param names', () => {
    const map = new Map([
      ['GET /users/:id', [{ responseUid: 'by-id' }]],
      ['GET /users/:userId', [{ responseUid: 'by-user-id' }]]
    ]);

    expect(findRouteMatches(map, 'GET', '/users/5').map(({ params }) => params)).toEqual([
      { id: '5' },
      { userId: '5' }
    ]);
  });
});

describe('evaluateRouteMatches', () => {
  const req = { headers: {}, query: {}, body: undefined };

  it('evaluates path rules against the param names of their own route', () => {
    const routeMap = new Map([
      ['GET /users/:id', [{ responseUid: 'fallback', responseName: 'Any user' }]],
      ['GET /users/:userId', [{ responseUid: 'vip', responseName: 'VIP user', rules: pathRule('userId', '5') }]]
    ]);

    const vip = evaluateRouteMatches(findRouteMatches(routeMap, 'GET', '/users/5'), req);
    expect(vip.selected.responseUid).toBe('vip');
    expect(vip.trace.selectionReason).toBe('specific_rules');
    expect(vip.trace.candidates.map(({ responseUid }) => responseUid)).toEqual(['fallback', 'vip']);

    const other = evaluateRouteMatches(findRouteMatches(routeMap, 'GET', '/users/7'), req);
    expect(other.selected.responseUid).toBe('fallback');
    expect(other.trace.candidates[1].conditions[0]).toMatchObject({ key: 'userId', actual: '7', pass: false });
  });

  it('reports no_route when there is nothing to evaluate', () => {
    expect(evaluateRouteMatches([], req)).toMatchObject({ selected: null, trace: { failureReason: 'no_route' } });
  });
});
