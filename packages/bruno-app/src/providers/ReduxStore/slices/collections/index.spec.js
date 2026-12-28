jest.mock('nanoid', () => ({
  customAlphabet: () => () => 'mock-uid'
}));

import { collectionsSlice } from './index';
import { hasRequestChanges } from 'utils/collections';

const {
  updateVar,
  setRequestVars,
  setFolderVars,
  setCollectionVars,
  updateFile,
  wsResponseReceived,
  initRunRequestEvent,
  runRequestEvent,
  requestCancelled,
  responseReceived,
  streamDataReceived,
  toggleSidebarSelection,
  setSidebarSelection,
  clearSidebarSelection,
  setLastClickedSidebarUid,
  collapseItem,
  expandItem,
  requestUrlChanged
} = collectionsSlice.actions;
const reducer = collectionsSlice.reducer;

const makeStateWith = (item) => ({
  collections: [
    {
      uid: 'col1',
      items: [item]
    }
  ]
});

const inputVars = [
  { uid: 'v1', name: 'numeric', value: 42, enabled: true, dataType: 'number' },
  { uid: 'v2', name: 'explicit_string', value: 'hi', enabled: true, dataType: 'string' },
  { uid: 'v3', name: 'plain', value: 'hello', enabled: true }
];

const assertGuardedVars = (vars) => {
  expect(vars).toHaveLength(3);
  expect(vars[0]).toMatchObject({ name: 'numeric', value: 42, dataType: 'number' });
  expect(vars[1]).toMatchObject({ name: 'explicit_string', value: 'hi' });
  expect(vars[1].dataType).toBeUndefined();
  expect(vars[2]).toMatchObject({ name: 'plain', value: 'hello' });
  expect(vars[2].dataType).toBeUndefined();
};

describe('setRequestVars — strips dataType: \'string\' (implicit default)', () => {
  it('drops a stray string-dataType on request vars and preserves typed datatypes', () => {
    const item = {
      uid: 'item1',
      type: 'http-request',
      request: { vars: { req: [], res: [] } }
    };

    const next = reducer(
      makeStateWith(item),
      setRequestVars({ collectionUid: 'col1', itemUid: 'item1', vars: inputVars, type: 'request' })
    );

    assertGuardedVars(next.collections[0].items[0].draft.request.vars.req);
  });
});

describe('setFolderVars — strips dataType: \'string\' (implicit default)', () => {
  it('drops a stray string-dataType on folder vars and preserves typed datatypes', () => {
    const folder = {
      uid: 'folder1',
      type: 'folder',
      root: { request: { vars: { req: [], res: [] } } }
    };

    const next = reducer(
      makeStateWith(folder),
      setFolderVars({ collectionUid: 'col1', folderUid: 'folder1', vars: inputVars, type: 'request' })
    );

    assertGuardedVars(next.collections[0].items[0].draft.request.vars.req);
  });
});

describe('setCollectionVars — strips dataType: \'string\' (implicit default)', () => {
  it('drops a stray string-dataType on collection vars and preserves typed datatypes', () => {
    const state = {
      collections: [
        {
          uid: 'col1',
          items: [],
          root: { request: { vars: { req: [], res: [] } } }
        }
      ]
    };

    const next = reducer(
      state,
      setCollectionVars({ collectionUid: 'col1', vars: inputVars, type: 'request' })
    );

    assertGuardedVars(next.collections[0].draft.root.request.vars.req);
  });
});

describe('updateFile — does not steal selection on non-selection edits', () => {
  it('editing the description of a non-selected file leaves the selected file selected', () => {
    const item = {
      uid: 'item1',
      type: 'http-request',
      request: {
        body: {
          file: [
            { uid: 'f1', filePath: '/tmp/readme.pdf', contentType: 'application/pdf', selected: true, description: '' },
            { uid: 'f2', filePath: '/tmp/plain.bin', contentType: 'application/octet-stream', selected: false, description: '' }
          ]
        }
      }
    };

    const next = reducer(
      makeStateWith(item),
      updateFile({
        collectionUid: 'col1',
        itemUid: 'item1',
        param: {
          uid: 'f2',
          filePath: '/tmp/plain.bin',
          contentType: 'application/octet-stream',
          description: 'a plain file',
          selected: false
        }
      })
    );

    const files = next.collections[0].items[0].draft.request.body.file;
    const f1 = files.find((p) => p.uid === 'f1');
    const f2 = files.find((p) => p.uid === 'f2');

    expect(f1.selected).toBe(true);
    expect(f2.selected).toBe(false);
    expect(f2.description).toBe('a plain file');
  });
});

describe('wsResponseReceived — disconnecting', () => {
  it('sets response status to DISCONNECTING', () => {
    const item = {
      uid: 'item1',
      type: 'ws-request',
      request: { url: 'ws://localhost:9', body: { ws: [] } },
      response: {
        status: 'CONNECTED',
        statusText: 'CONNECTED',
        responses: []
      },
      requestSent: { timestamp: Date.now() }
    };

    const next = reducer(
      makeStateWith(item),
      wsResponseReceived({
        itemUid: 'item1',
        collectionUid: 'col1',
        eventType: 'disconnecting',
        eventData: {}
      })
    );

    expect(next.collections[0].items[0].response).toMatchObject({
      status: 'DISCONNECTING',
      statusText: 'DISCONNECTING'
    });
  });
});

describe('chunked HTML preview', () => {
  const ids = { collectionUid: 'col1', itemUid: 'item1', requestUid: 'run1' };
  const preview = runRequestEvent({ ...ids, type: 'html-preview', text: 'partial' });
  const initial = makeStateWith({ uid: ids.itemUid, requestUid: ids.requestUid, requestState: 'sending' });
  const item = (state) => state.collections[0].items[0];

  it('does not mark the request as edited when the preview changes', () => {
    const original = item(initial);
    const state = makeStateWith({ ...original, draft: { ...original } });
    expect(hasRequestChanges(item(reducer(state, preview)))).toBe(false);
  });

  it('only accepts updates during the active request', () => {
    const sending = reducer(initial, preview);
    expect(item(sending).htmlPreview).toBe('partial');
    const received = reducer(sending, responseReceived({ ...ids, response: { status: 200 } }));
    expect(item(received).htmlPreview).toBeUndefined();
    expect(item(reducer(received, preview)).htmlPreview).toBeUndefined();
  });

  it('discards cancelled previews and ignores stale updates during a retry', () => {
    const cancelled = reducer(reducer(initial, preview), requestCancelled(ids));
    expect(item(cancelled).htmlPreview).toBeUndefined();
    const retry = { ...ids, requestUid: 'run2' };
    const next = reducer(cancelled, initRunRequestEvent(retry));
    const queued = reducer(next, runRequestEvent({ ...retry, type: 'request-queued' }));
    expect(item(reducer(queued, preview)).htmlPreview).toBeUndefined();
  });
});

describe('streamDataReceived', () => {
  const makeStreamItem = () => ({
    uid: 'item1',
    type: 'http-request',
    request: { url: 'http://localhost:9/sse' },
    response: {
      status: 200,
      dataBuffer: Buffer.alloc(0).toJSON(),
      size: 0
    }
  });

  const encode = (text) => Buffer.from(text).toString('base64');

  it('adds one incoming message per event and appends the chunk to the response buffer', () => {
    const chunk = 'data: {"a":1}\n\ndata: hello\n\n';

    const next = reducer(
      makeStateWith(makeStreamItem()),
      streamDataReceived({
        itemUid: 'item1',
        collectionUid: 'col1',
        timestamp: 1000,
        dataBuffer: Buffer.from(chunk).toJSON(),
        messages: [
          { seq: 1, message: '{"a":1}', dataBuffer: encode('{"a":1}') },
          { seq: 2, message: 'hello', dataBuffer: encode('hello') }
        ]
      })
    );

    const { response } = next.collections[0].items[0];
    expect(response.data).toEqual([
      { seq: 1, message: '{"a":1}', dataBuffer: encode('{"a":1}'), type: 'incoming', timestamp: 1000 },
      { seq: 2, message: 'hello', dataBuffer: encode('hello'), type: 'incoming', timestamp: 1000 }
    ]);
    expect(Buffer.from(response.dataBuffer).toString()).toBe(chunk);
    expect(response.size).toBe(Buffer.byteLength(chunk));
  });

  it('adds the messages and leaves the response buffer unchanged when the payload has no chunk', () => {
    const chunk = 'data: first\n\n';
    const afterChunk = reducer(
      makeStateWith(makeStreamItem()),
      streamDataReceived({
        itemUid: 'item1',
        collectionUid: 'col1',
        timestamp: 1000,
        dataBuffer: Buffer.from(chunk).toJSON(),
        messages: [{ seq: 1, message: 'first', dataBuffer: encode('first') }]
      })
    );

    const next = reducer(
      afterChunk,
      streamDataReceived({
        itemUid: 'item1',
        collectionUid: 'col1',
        timestamp: 2000,
        messages: [{ seq: 2, message: 'last', dataBuffer: encode('last') }]
      })
    );

    const { response } = next.collections[0].items[0];
    expect(response.data.map(({ message }) => message)).toEqual(['first', 'last']);
    expect(Buffer.from(response.dataBuffer).toString()).toBe(chunk);
    expect(response.size).toBe(Buffer.byteLength(chunk));
  });
});

describe('sidebar selection reducers', () => {
  const baseState = { selectedSidebarUids: [], lastClickedSidebarUid: null };

  it('toggleSidebarSelection adds then removes a uid', () => {
    let state = reducer(baseState, toggleSidebarSelection('a'));
    expect(state.selectedSidebarUids).toEqual(['a']);

    state = reducer(state, toggleSidebarSelection('a'));
    expect(state.selectedSidebarUids).toEqual([]);
  });

  it('setSidebarSelection replaces the selection wholesale', () => {
    const state = reducer(baseState, setSidebarSelection(['a', 'b', 'c']));
    expect(state.selectedSidebarUids).toEqual(['a', 'b', 'c']);
  });

  it('clearSidebarSelection empties the selection and the shift-click anchor', () => {
    const state = reducer(
      { selectedSidebarUids: ['a', 'b'], lastClickedSidebarUid: 'a' },
      clearSidebarSelection()
    );
    expect(state.selectedSidebarUids).toEqual([]);
    expect(state.lastClickedSidebarUid).toBeNull();
  });

  it('setLastClickedSidebarUid sets the shift-click anchor', () => {
    const state = reducer(baseState, setLastClickedSidebarUid('b'));
    expect(state.lastClickedSidebarUid).toBe('b');
  });
});

describe('collapseItem', () => {
  it('collapses a folder without affecting nested items', () => {
    const folder = {
      uid: 'folder1',
      type: 'folder',
      collapsed: false,
      items: [
        {
          uid: 'nested1',
          type: 'folder',
          collapsed: false,
          items: [{ uid: 'req1', type: 'http-request', request: {}, collapsed: false }]
        }
      ]
    };

    const next = reducer(
      makeStateWith(folder),
      collapseItem({ collectionUid: 'col1', itemUid: 'folder1' })
    );

    const [collapsedFolder] = next.collections[0].items;
    expect(collapsedFolder.collapsed).toBe(true);
    expect(collapsedFolder.items[0].collapsed).toBe(false);
    expect(collapsedFolder.items[0].items[0].collapsed).toBe(false);
  });
});

describe('expandItem', () => {
  it('expands a folder without affecting nested items', () => {
    const folder = {
      uid: 'folder1',
      type: 'folder',
      collapsed: true,
      items: [
        {
          uid: 'nested1',
          type: 'folder',
          collapsed: true,
          items: [{ uid: 'req1', type: 'http-request', request: {}, collapsed: true }]
        }
      ]
    };

    const next = reducer(
      makeStateWith(folder),
      expandItem({ collectionUid: 'col1', itemUid: 'folder1' })
    );

    const [expandedFolder] = next.collections[0].items;
    expect(expandedFolder.collapsed).toBe(false);
    expect(expandedFolder.items[0].collapsed).toBe(true);
    expect(expandedFolder.items[0].items[0].collapsed).toBe(true);
  });

  it('expands a request so its response examples render', () => {
    const request = { uid: 'req1', type: 'http-request', request: {}, collapsed: true };

    const next = reducer(
      makeStateWith(request),
      expandItem({ collectionUid: 'col1', itemUid: 'req1' })
    );

    expect(next.collections[0].items[0].collapsed).toBe(false);
  });
});

describe('updateVar — dataType is only changed when the caller says so', () => {
  const itemWithTypedVar = () => ({
    uid: 'item1',
    type: 'http-request',
    request: { vars: { req: [{ uid: 'v1', name: 'count', value: '42', enabled: true, dataType: 'number' }], res: [] } }
  });

  const reqVarsAfter = (payloadVar) =>
    reducer(makeStateWith(itemWithTypedVar()), updateVar({ collectionUid: 'col1', itemUid: 'item1', type: 'request', var: payloadVar }))
      .collections[0].items[0].draft.request.vars.req;

  it('keeps an existing dataType when the payload carries none', () => {
    const vars = reqVarsAfter({ uid: 'v1', name: 'count', value: '43', enabled: true });

    expect(vars[0]).toMatchObject({ value: '43', dataType: 'number' });
  });

  it('clears the dataType when the caller explicitly says string', () => {
    const vars = reqVarsAfter({ uid: 'v1', name: 'count', value: 'abc', enabled: true, dataType: 'string' });

    expect(vars[0]).toMatchObject({ value: 'abc' });
    expect(vars[0].dataType).toBeUndefined();
  });

  it('replaces the dataType when the caller names a different one', () => {
    const vars = reqVarsAfter({ uid: 'v1', name: 'count', value: 'true', enabled: true, dataType: 'boolean' });

    expect(vars[0]).toMatchObject({ value: 'true', dataType: 'boolean' });
  });
});

describe('requestUrlChanged — keeps query param descriptions', () => {
  const itemWithDescribedParams = () => ({
    uid: 'item1',
    type: 'http-request',
    request: {
      url: 'https://example.com/users/:id?page=1',
      params: [
        { uid: 'q1', name: 'page', value: '1', description: 'page number', type: 'query', enabled: true },
        { uid: 'p1', name: 'id', value: '7', description: 'user id', type: 'path', enabled: true }
      ]
    }
  });

  const paramsAfter = (url) =>
    reducer(makeStateWith(itemWithDescribedParams()), requestUrlChanged({ collectionUid: 'col1', itemUid: 'item1', url }))
      .collections[0].items[0].draft.request.params;

  it('keeps the description when a query param value changes', () => {
    const params = paramsAfter('https://example.com/users/:id?page=2');

    expect(params.find((p) => p.name === 'page')).toMatchObject({ uid: 'q1', value: '2', description: 'page number' });
  });

  it('keeps existing descriptions when a new query param is added', () => {
    const params = paramsAfter('https://example.com/users/:id?page=1&limit=10');

    expect(params.find((p) => p.name === 'page')).toMatchObject({ uid: 'q1', description: 'page number' });
    expect(params.find((p) => p.name === 'id')).toMatchObject({ uid: 'p1', description: 'user id' });
  });

  it('keeps the description when a query param is renamed', () => {
    const params = paramsAfter('https://example.com/users/:id?pageNumber=1');

    expect(params.find((p) => p.name === 'pageNumber')).toMatchObject({ uid: 'q1', description: 'page number' });
  });

  it('does not give a new param the description of an existing param with the same value', () => {
    const params = paramsAfter('https://example.com/users/:id?limit=1&page=1');

    expect(params.find((p) => p.name === 'page')).toMatchObject({ uid: 'q1', description: 'page number' });
    expect(params.find((p) => p.name === 'limit').description).toBeUndefined();
  });
});
