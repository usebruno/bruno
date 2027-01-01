import {
  findCollectionsInClonedRepository,
  newHttpRequest,
  removeCollection,
  revealItemInSidebar,
  revealTabInSidebar,
  tryResponseExample
} from './actions';

const mockUuid = jest.fn();

jest.mock('utils/common', () => ({
  uuid: () => mockUuid(),
  waitForNextTick: () => Promise.resolve(),
  safeParseJSON: (value) => {
    try {
      return JSON.parse(value);
    } catch (e) {
      return value;
    }
  },
  safeStringifyJSON: (value) => JSON.stringify(value)
}));

describe('collection actions', () => {
  beforeEach(() => {
    mockUuid
      .mockReturnValueOnce('request-uid')
      .mockReturnValueOnce('task-uid');

    window.ipcRenderer = {
      invoke: jest.fn().mockResolvedValue()
    };
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('newHttpRequest', () => {
    it('should pass requestPaneTab into the queued open request task', async () => {
      const dispatch = jest.fn();
      const getState = () => ({
        collections: {
          tempDirectories: {
            'collection-uid': 'C:\\bruno\\tmp\\transient\\collection'
          },
          collections: [
            {
              uid: 'collection-uid',
              pathname: 'C:\\bruno\\collection',
              format: 'bru',
              items: []
            }
          ]
        }
      });

      await newHttpRequest({
        requestName: 'demo.pdf',
        filename: 'demo.pdf',
        requestType: 'http-request',
        requestUrl: 'https://example-bucket.s3.amazonaws.com/demo.pdf?x-id=PutObject',
        requestMethod: 'PUT',
        collectionUid: 'collection-uid',
        itemUid: null,
        isTransient: true,
        requestPaneTab: 'body',
        auth: {
          mode: 'none'
        },
        settings: {
          encodeUrl: false
        }
      })(dispatch, getState);

      expect(window.ipcRenderer.invoke).toHaveBeenCalledWith(
        'renderer:new-request',
        expect.stringContaining('demo.pdf.bru'),
        expect.objectContaining({
          uid: 'request-uid',
          isTransient: true,
          request: expect.objectContaining({
            method: 'PUT',
            url: 'https://example-bucket.s3.amazonaws.com/demo.pdf?x-id=PutObject',
            auth: {
              mode: 'none'
            }
          }),
          settings: {
            encodeUrl: false
          }
        })
      );

      expect(dispatch).toHaveBeenCalledWith({
        type: 'app/insertTaskIntoQueue',
        payload: expect.objectContaining({
          uid: 'task-uid',
          type: 'OPEN_REQUEST',
          collectionUid: 'collection-uid',
          preview: false,
          requestPaneTab: 'body'
        })
      });
    });
  });

  const makeCollection = (overrides = {}) => ({
    uid: 'collection-uid',
    collapsed: true,
    mountStatus: 'mounted',
    isLoading: false,
    items: [
      {
        uid: 'folder-a',
        type: 'folder',
        collapsed: true,
        items: [
          {
            uid: 'folder-b',
            type: 'folder',
            collapsed: true,
            items: [{ uid: 'deep-req', type: 'http-request', request: {}, collapsed: true }]
          }
        ]
      }
    ],
    ...overrides
  });

  const makeGetState = (collection) => () => ({ collections: { collections: [collection] } });

  describe('findCollectionsInClonedRepository', () => {
    it('searches the whole cloned repository and returns the collections and the broken collection paths', async () => {
      window.ipcRenderer.invoke.mockResolvedValue({
        folders: [],
        collections: [{ path: '/repos/api/payments', name: 'Payments' }],
        brokenCollectionPaths: ['/repos/api/broken'],
        unreadableFolderCount: 0,
        stoppedEarly: false
      });

      const result = await findCollectionsInClonedRepository('/repos/api')();

      expect(window.ipcRenderer.invoke).toHaveBeenCalledWith('renderer:collection-search:find-in-folders', {
        requestId: 'request-uid',
        paths: ['/repos/api'],
        wholeRepository: true
      });
      expect(result).toEqual({
        items: [{ pathname: '/repos/api/payments', name: 'Payments' }],
        skippedItems: ['/repos/api/broken']
      });
    });

    it('returns the collections and skipped paths sorted by path, whatever order the search found them in', async () => {
      window.ipcRenderer.invoke.mockResolvedValue({
        folders: [],
        collections: [
          { path: '/repos/api/services/users', name: 'Users' },
          { path: '/repos/api/billing', name: 'Billing' },
          { path: '/repos/api/services/orders', name: 'Orders' }
        ],
        brokenCollectionPaths: ['/repos/api/z-broken', '/repos/api/a-broken'],
        unreadableFolderCount: 0,
        stoppedEarly: false
      });

      const result = await findCollectionsInClonedRepository('/repos/api')();

      expect(result.items.map(({ pathname }) => pathname)).toEqual([
        '/repos/api/billing',
        '/repos/api/services/orders',
        '/repos/api/services/users'
      ]);
      expect(result.skippedItems).toEqual(['/repos/api/a-broken', '/repos/api/z-broken']);
    });

    it('fails when the search fails', async () => {
      window.ipcRenderer.invoke.mockRejectedValue(new Error('disk failure'));

      await expect(findCollectionsInClonedRepository('/repos/api')()).rejects.toThrow('disk failure');
    });

    it.each(['not-found', 'no-access', 'not-a-folder', 'unreadable'])(
      'fails when the cloned repository folder is %s',
      async (status) => {
        window.ipcRenderer.invoke.mockResolvedValue({
          folders: [{ path: '/repos/api', status, collectionPaths: [], importableFiles: [] }],
          collections: [],
          brokenCollectionPaths: [],
          unreadableFolderCount: 0,
          stoppedEarly: false
        });

        await expect(findCollectionsInClonedRepository('/repos/api')()).rejects.toThrow(
          `Unable to read cloned repository (${status})`
        );
      }
    );

    it('returns an empty list when the cloned repository folder is readable but has no collections', async () => {
      window.ipcRenderer.invoke.mockResolvedValue({
        folders: [{ path: '/repos/api', status: 'folder', collectionPaths: [], importableFiles: [] }],
        collections: [],
        brokenCollectionPaths: [],
        unreadableFolderCount: 0,
        stoppedEarly: false
      });

      await expect(findCollectionsInClonedRepository('/repos/api')()).resolves.toEqual({ items: [], skippedItems: [] });
    });
  });

  describe('revealItemInSidebar', () => {
    it('expands the collapsed collection and every ancestor folder, leaving the target alone', () => {
      const dispatch = jest.fn();
      const status = revealItemInSidebar({ collectionUid: 'collection-uid', itemUid: 'deep-req' })(
        dispatch,
        makeGetState(makeCollection())
      );

      expect(status).toBe(true);
      expect(dispatch.mock.calls.map(([action]) => action)).toEqual([
        { type: 'collections/expandCollection', payload: 'collection-uid' },
        { type: 'collections/expandItem', payload: { collectionUid: 'collection-uid', itemUid: 'folder-a' } },
        { type: 'collections/expandItem', payload: { collectionUid: 'collection-uid', itemUid: 'folder-b' } }
      ]);
    });

    it('does not dispatch for ancestors that are already expanded', () => {
      const collection = makeCollection({ collapsed: false });
      collection.items[0].collapsed = false;

      const dispatch = jest.fn();
      revealItemInSidebar({ collectionUid: 'collection-uid', itemUid: 'deep-req' })(
        dispatch,
        makeGetState(collection)
      );

      expect(dispatch.mock.calls.map(([action]) => action)).toEqual([
        { type: 'collections/expandItem', payload: { collectionUid: 'collection-uid', itemUid: 'folder-b' } }
      ]);
    });

    it('expands the target itself when expandTarget is set', () => {
      const dispatch = jest.fn();
      revealItemInSidebar({ collectionUid: 'collection-uid', itemUid: 'deep-req', expandTarget: true })(
        dispatch,
        makeGetState(makeCollection())
      );

      expect(dispatch).toHaveBeenCalledWith({
        type: 'collections/expandItem',
        payload: { collectionUid: 'collection-uid', itemUid: 'deep-req' }
      });
    });

    it('leaves the sidebar untouched for a tab uid that is not a tree item', () => {
      const dispatch = jest.fn();
      const status = revealItemInSidebar({ collectionUid: 'collection-uid', itemUid: 'collection-uid' })(
        dispatch,
        makeGetState(makeCollection())
      );

      expect(status).toBe(true);
      expect(dispatch).not.toHaveBeenCalled();
    });

    it('reports pending while the collection is still loading so the caller can retry', () => {
      const dispatch = jest.fn();
      const loading = revealItemInSidebar({ collectionUid: 'collection-uid', itemUid: 'not-yet-loaded' })(
        dispatch,
        makeGetState(makeCollection({ isLoading: true }))
      );
      const mounting = revealItemInSidebar({ collectionUid: 'collection-uid', itemUid: 'not-yet-loaded' })(
        dispatch,
        makeGetState(makeCollection({ mountStatus: 'mounting' }))
      );

      expect(loading).toBe(false);
      expect(mounting).toBe(false);
      expect(dispatch).not.toHaveBeenCalled();
    });

    it('skips an unknown collection', () => {
      const dispatch = jest.fn();
      const status = revealItemInSidebar({ collectionUid: 'missing', itemUid: 'deep-req' })(
        dispatch,
        makeGetState(makeCollection())
      );

      expect(status).toBe(true);
      expect(dispatch).not.toHaveBeenCalled();
    });
  });

  describe('revealTabInSidebar', () => {
    const makeGetStateWithTabs = (collection, tabs) => () => ({
      collections: { collections: [collection] },
      tabs: { tabs }
    });

    it('reveals the item behind a request tab', () => {
      const getState = makeGetStateWithTabs(makeCollection(), [
        { uid: 'deep-req', collectionUid: 'collection-uid', type: 'http-request' }
      ]);
      const dispatch = jest.fn((action) => (typeof action === 'function' ? action(dispatch, getState) : action));

      expect(revealTabInSidebar('deep-req')(dispatch, getState)).toBe(true);
      expect(dispatch).toHaveBeenCalledWith({
        type: 'collections/expandItem',
        payload: { collectionUid: 'collection-uid', itemUid: 'folder-a' }
      });
    });

    it('reveals the parent request behind a response-example tab and expands it', () => {
      const getState = makeGetStateWithTabs(makeCollection(), [
        { uid: 'example-uid', collectionUid: 'collection-uid', type: 'response-example', itemUid: 'deep-req' }
      ]);
      const dispatch = jest.fn((action) => (typeof action === 'function' ? action(dispatch, getState) : action));

      revealTabInSidebar('example-uid')(dispatch, getState);

      expect(dispatch).toHaveBeenCalledWith({
        type: 'collections/expandItem',
        payload: { collectionUid: 'collection-uid', itemUid: 'deep-req' }
      });
    });

    it('skips a tab that belongs to no collection', () => {
      const getState = makeGetStateWithTabs(makeCollection(), [{ uid: 'workspace-overview', type: 'workspaceOverview' }]);
      const dispatch = jest.fn();

      expect(revealTabInSidebar('workspace-overview')(dispatch, getState)).toBe(true);
      expect(dispatch).not.toHaveBeenCalled();
    });

    describe('reveal request token', () => {
      const findRevealRequest = (dispatch) => dispatch.mock.calls
        .map(([action]) => action)
        .find((action) => action?.type === 'tabs/setSidebarRevealRequest');

      beforeEach(() => {
        jest.spyOn(Date, 'now').mockReturnValue(1234);
      });

      afterEach(() => {
        Date.now.mockRestore();
      });

      it('stamps a request so a repeat reveal of the same tab still scrolls', () => {
        const getState = makeGetStateWithTabs(makeCollection(), [
          { uid: 'deep-req', collectionUid: 'collection-uid', type: 'http-request' }
        ]);
        const dispatch = jest.fn((action) => (typeof action === 'function' ? action(dispatch, getState) : action));

        revealTabInSidebar('deep-req')(dispatch, getState);

        expect(findRevealRequest(dispatch).payload).toEqual({ uid: 'deep-req', requestedAt: 1234 });
      });

      it('stamps a collection tab even though it resolves no tree item', () => {
        const getState = makeGetStateWithTabs(makeCollection(), [
          { uid: 'collection-uid', collectionUid: 'collection-uid', type: 'collection-settings' }
        ]);
        const dispatch = jest.fn((action) => (typeof action === 'function' ? action(dispatch, getState) : action));

        expect(revealTabInSidebar('collection-uid')(dispatch, getState)).toBe(true);
        expect(findRevealRequest(dispatch).payload).toEqual({ uid: 'collection-uid', requestedAt: 1234 });
      });

      it('does not stamp while the collection is still loading', () => {
        const getState = makeGetStateWithTabs(makeCollection({ isLoading: true }), [
          { uid: 'not-yet-loaded', collectionUid: 'collection-uid', type: 'http-request' }
        ]);
        const dispatch = jest.fn((action) => (typeof action === 'function' ? action(dispatch, getState) : action));

        expect(revealTabInSidebar('not-yet-loaded')(dispatch, getState)).toBe(false);
        expect(findRevealRequest(dispatch)).toBeUndefined();
      });
    });
  });

  describe('tryResponseExample', () => {
    const exampleRequest = {
      url: 'http://localhost:8081/api/echo/anything/:id?verbose=true',
      method: 'POST',
      headers: [{ uid: 'h1', name: 'Content-Type', value: 'application/json', enabled: true }],
      params: [
        { uid: 'p1', name: 'verbose', value: 'true', type: 'query', enabled: true },
        { uid: 'p2', name: 'id', value: '42', type: 'path', enabled: true }
      ],
      body: { mode: 'json', json: '{"name":"bruno"}' }
    };

    const buildState = ({ transientNames = [] } = {}) => ({
      collections: {
        tempDirectories: { 'collection-uid': '/tmp/transient/collection' },
        collections: [
          {
            uid: 'collection-uid',
            pathname: '/bruno/collection',
            format: 'yml',
            items: [
              {
                uid: 'item-uid',
                type: 'http-request',
                name: 'Get User',
                pathname: '/bruno/collection/get-user.yml',
                request: { method: 'GET', url: exampleRequest.url, auth: { mode: 'bearer', bearer: { token: 'abc' } } },
                examples: [{ uid: 'example-uid', name: 'Success', type: 'http-request', request: exampleRequest }]
              },
              ...transientNames.map((name, index) => ({
                uid: `transient-${index}`,
                type: 'http-request',
                name,
                isTransient: true,
                pathname: `/tmp/transient/collection/${name}.yml`,
                request: { method: 'GET', url: '' }
              }))
            ]
          }
        ]
      }
    });

    it('creates a transient request from the example and queues an auto-sent open task', async () => {
      const getState = () => buildState();
      const dispatch = jest.fn((action) => (typeof action === 'function' ? action(dispatch, getState) : action));

      await tryResponseExample({ itemUid: 'item-uid', collectionUid: 'collection-uid', exampleUid: 'example-uid' })(dispatch, getState);

      expect(window.ipcRenderer.invoke).toHaveBeenCalledWith(
        'renderer:new-request',
        expect.stringContaining('Untitled 1.yml'),
        expect.objectContaining({
          name: 'Untitled 1',
          isTransient: true,
          request: expect.objectContaining({
            method: 'POST',
            url: exampleRequest.url,
            headers: exampleRequest.headers,
            params: exampleRequest.params,
            body: exampleRequest.body,
            auth: { mode: 'inherit' }
          })
        })
      );

      const queuedTask = dispatch.mock.calls.map(([action]) => action).find((action) => action?.type === 'app/insertTaskIntoQueue');
      expect(queuedTask.payload).toEqual(
        expect.objectContaining({
          type: 'OPEN_REQUEST',
          collectionUid: 'collection-uid',
          preview: false,
          autoSend: true
        })
      );
    });

    it('passes enabled folder variables from the source request folders to the transient request', async () => {
      const getState = () => ({
        collections: {
          tempDirectories: { 'collection-uid': '/tmp/transient/collection' },
          collections: [
            {
              uid: 'collection-uid',
              pathname: '/bruno/collection',
              format: 'yml',
              activeEnvironmentUid: 'env-uid',
              environments: [
                {
                  uid: 'env-uid',
                  variables: [{ uid: 'env-shadowed', name: 'shadowedByEnv', value: 'env', enabled: true }]
                }
              ],
              items: [
                {
                  uid: 'outer-folder-uid',
                  type: 'folder',
                  name: 'api',
                  pathname: '/bruno/collection/api',
                  root: {
                    request: {
                      vars: {
                        req: [
                          { uid: 'outer-base-url', name: 'baseUrl', value: 'https://outer.example.com', enabled: true },
                          { uid: 'outer-only', name: 'outerOnly', value: 'outer', enabled: true },
                          { uid: 'folder-shadowed', name: 'shadowedByEnv', value: 'folder', enabled: true }
                        ]
                      }
                    }
                  },
                  items: [
                    {
                      uid: 'inner-folder-uid',
                      type: 'folder',
                      name: 'v1',
                      pathname: '/bruno/collection/api/v1',
                      root: {
                        request: {
                          vars: {
                            req: [
                              { uid: 'inner-base-url', name: 'baseUrl', value: 'https://inner.example.com', enabled: true },
                              { uid: 'inner-only', name: 'innerOnly', value: 'inner', enabled: true },
                              { uid: 'disabled-var', name: 'disabledVar', value: 'disabled', enabled: false }
                            ]
                          }
                        }
                      },
                      items: [
                        {
                          uid: 'item-uid',
                          type: 'http-request',
                          name: 'Get User',
                          pathname: '/bruno/collection/api/v1/get-user.yml',
                          request: { method: 'GET', url: '{{baseUrl}}/users' },
                          examples: [{ uid: 'example-uid', name: 'Success', type: 'http-request', request: exampleRequest }]
                        }
                      ]
                    }
                  ]
                }
              ]
            }
          ]
        }
      });
      const dispatch = jest.fn((action) => (typeof action === 'function' ? action(dispatch, getState) : action));

      await tryResponseExample({ itemUid: 'item-uid', collectionUid: 'collection-uid', exampleUid: 'example-uid' })(dispatch, getState);

      const transientRequest = window.ipcRenderer.invoke.mock.calls.find(([channel]) => channel === 'renderer:new-request')[2];
      const requestVars = transientRequest.request.vars.req;
      expect(requestVars.filter((variable) => variable.name === 'baseUrl')).toEqual([
        expect.objectContaining({ value: 'https://inner.example.com' })
      ]);
      expect(requestVars).toEqual(expect.arrayContaining([
        expect.objectContaining({ name: 'outerOnly', value: 'outer' }),
        expect.objectContaining({ name: 'innerOnly', value: 'inner' }),
        expect.objectContaining({ name: 'shadowedByEnv', value: 'folder' })
      ]));
      expect(requestVars.some((variable) => variable.name === 'disabledVar')).toBe(false);
    });

    it('keeps enabled request-level vars of the example ahead of inherited folder vars', async () => {
      const base = buildState();
      base.collections.collections[0].items = [
        {
          uid: 'folder-uid',
          type: 'folder',
          name: 'api',
          pathname: '/bruno/collection/api',
          root: {
            request: {
              vars: {
                req: [{ uid: 'folder-base-url', name: 'baseUrl', value: 'https://folder.example.com', enabled: true }]
              }
            }
          },
          items: [
            {
              ...base.collections.collections[0].items[0],
              pathname: '/bruno/collection/api/get-user.yml',
              examples: [
                {
                  uid: 'example-uid',
                  name: 'Success',
                  type: 'http-request',
                  request: {
                    ...exampleRequest,
                    vars: {
                      req: [{ uid: 'example-base-url', name: 'baseUrl', value: 'https://example.example.com', enabled: true }]
                    }
                  }
                }
              ]
            }
          ]
        }
      ];
      const getState = () => base;
      const dispatch = jest.fn((action) => (typeof action === 'function' ? action(dispatch, getState) : action));

      await tryResponseExample({ itemUid: 'item-uid', collectionUid: 'collection-uid', exampleUid: 'example-uid' })(dispatch, getState);

      const transientRequest = window.ipcRenderer.invoke.mock.calls.find(([channel]) => channel === 'renderer:new-request')[2];
      expect(transientRequest.request.vars.req.filter((variable) => variable.name === 'baseUrl')).toEqual([
        expect.objectContaining({ value: 'https://example.example.com' })
      ]);
    });

    it('numbers the request after the transient requests already open', async () => {
      const getState = () => buildState({ transientNames: ['Untitled 1', 'Untitled 2'] });
      const dispatch = jest.fn((action) => (typeof action === 'function' ? action(dispatch, getState) : action));

      await tryResponseExample({ itemUid: 'item-uid', collectionUid: 'collection-uid', exampleUid: 'example-uid' })(dispatch, getState);

      expect(window.ipcRenderer.invoke).toHaveBeenCalledWith(
        'renderer:new-request',
        expect.stringContaining('Untitled 3.yml'),
        expect.objectContaining({ name: 'Untitled 3' })
      );
    });
  });

  describe('removeCollection', () => {
    it('tells the main process the name of the collection it closes', async () => {
      const getState = () => ({
        collections: { collections: [{ uid: 'collection-uid', name: 'Billing', pathname: '/bruno/billing' }] },
        workspaces: { workspaces: [{ uid: 'workspace-uid', pathname: '/bruno/workspace' }], activeWorkspaceUid: 'workspace-uid' }
      });

      await removeCollection('collection-uid')(jest.fn(), getState);

      expect(window.ipcRenderer.invoke).toHaveBeenCalledWith(
        'renderer:remove-collection',
        '/bruno/billing',
        'collection-uid',
        '/bruno/workspace',
        'Billing'
      );
    });
  });
});
