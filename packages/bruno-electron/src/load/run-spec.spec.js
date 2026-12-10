const { slimCollectionForRun } = require('./run-spec');
const { createExecutionContext } = require('../engine/context');

const largeResponse = { data: 'x'.repeat(100000), headers: {}, timeline: [] };

const collection = {
  uid: 'c1',
  name: 'Shop',
  pathname: '/tmp/shop',
  root: { request: { vars: { req: [{ name: 'base', value: '1', enabled: true }] } } },
  brunoConfig: { scripts: {} },
  securityConfig: { jsSandboxMode: 'safe' },
  environments: [{ uid: 'e1', variables: [] }],
  runnerResult: { items: [largeResponse] },
  timeline: [largeResponse],
  items: [
    {
      uid: 'f1',
      type: 'folder',
      name: 'users',
      root: { request: { headers: [] } },
      draft: { request: { headers: [{ name: 'x', value: '1', enabled: true }] } },
      items: [
        {
          uid: 'r1',
          type: 'http-request',
          name: 'list',
          seq: 1,
          pathname: '/tmp/shop/users/list.bru',
          request: { method: 'GET', url: 'http://localhost' },
          draft: { uid: 'r1', request: { method: 'POST', url: 'http://localhost' }, response: largeResponse },
          response: largeResponse,
          examples: [largeResponse],
          requestState: 'received'
        }
      ]
    }
  ]
};

describe('run snapshot', () => {
  it('keeps what the request pipeline reads and drops stored UI state', () => {
    const slim = slimCollectionForRun(collection);
    const request = slim.items[0].items[0];

    expect(Object.keys(slim).sort()).toEqual(['brunoConfig', 'items', 'name', 'pathname', 'root', 'securityConfig', 'uid']);
    expect(slim.items[0].draft).toEqual(collection.items[0].draft);
    expect(request).toEqual({
      uid: 'r1',
      type: 'http-request',
      name: 'list',
      seq: 1,
      pathname: '/tmp/shop/users/list.bru',
      request: { method: 'GET', url: 'http://localhost' },
      draft: { uid: 'r1', request: { method: 'POST', url: 'http://localhost' } }
    });
    expect(JSON.stringify(slim).length).toBeLessThan(2000);
  });

  it('gives each execution context its own collection variables without copying requests', () => {
    const slim = slimCollectionForRun(collection);
    const first = createExecutionContext({ collection: slim });
    const second = createExecutionContext({ collection: slim });

    first.collection.root.request.vars.req[0].value = 'changed';
    expect(second.collection.root.request.vars.req[0].value).toBe('1');
    expect(slim.root.request.vars.req[0].value).toBe('1');
    expect(first.collection.items).toBe(second.collection.items);
  });
});
