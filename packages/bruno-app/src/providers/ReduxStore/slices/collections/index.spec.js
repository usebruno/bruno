import { collectionsSlice } from './index';

const {
  updateVar,
  setRequestVars,
  setFolderVars,
  setCollectionVars,
  updateFile,
  wsResponseReceived,
  streamDataReceived,
  toggleSidebarSelection,
  setSidebarSelection,
  clearSidebarSelection,
  setLastClickedSidebarUid,
  collapseItem,
  expandItem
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

describe('streamDataReceived', () => {
  const makeStreamItem = () => ({
    uid: 'item1',
    type: 'http-request',
    response: {
      status: 200,
      stream: { running: true },
      data: '',
      dataBuffer: '',
      size: 0
    }
  });

  it('tracks byte size accurately for multi-byte UTF-8 events and buffer-only updates', () => {
    let state = makeStateWith(makeStreamItem());
    const skippedBuf = Buffer.from('\n\n', 'utf8');
    const eventText = 'data: 🚀\n\n';
    const eventBuf = Buffer.from(eventText, 'utf8');

    // Simulate JSON round-trip over Electron IPC (`Buffer` -> `{ type: 'Buffer', data: [...] }`)
    state = reducer(
      state,
      streamDataReceived({
        collectionUid: 'col1',
        itemUid: 'item1',
        seq: 0,
        timestamp: 1000,
        data: { data: null, dataBuffer: JSON.parse(JSON.stringify(skippedBuf)) }
      })
    );

    expect(state.collections[0].items[0].response.data).toBe('');
    expect(state.collections[0].items[0].response.size).toBe(skippedBuf.length);

    state = reducer(
      state,
      streamDataReceived({
        collectionUid: 'col1',
        itemUid: 'item1',
        seq: 1,
        timestamp: 2000,
        data: { data: eventText, dataBuffer: JSON.parse(JSON.stringify(eventBuf)) }
      })
    );

    const response = state.collections[0].items[0].response;
    expect(response.data).toHaveLength(1);
    expect(response.data[0].message).toBe(eventText);
    expect(response.size).toBe(skippedBuf.length + eventBuf.length);
    expect(Buffer.from(response.dataBuffer).toString('utf8')).toBe('\n\ndata: 🚀\n\n');
  });

  it('computes byte size without NaN when data.data is a parsed JSON object', () => {
    const jsonBuf = Buffer.from('{"ok":true}\n\n', 'utf8');
    const next = reducer(
      makeStateWith(makeStreamItem()),
      streamDataReceived({
        collectionUid: 'col1',
        itemUid: 'item1',
        seq: 1,
        timestamp: 1000,
        data: { data: { ok: true }, dataBuffer: jsonBuf }
      })
    );

    const response = next.collections[0].items[0].response;
    expect(response.size).toBe(jsonBuf.length);
    expect(response.data).toHaveLength(1);
  });

  it('appends one timeline row per event and preserves raw per-event hexdump bytes for batched payloads', () => {
    const skippedBuf = Buffer.from('\n\n', 'utf8');
    const latin1EventBuf = Buffer.from('data: caf\xe9\n\n', 'latin1'); // raw 0xe9 byte
    const utf8EventBuf = Buffer.from('data: 🚀\n\n', 'utf8');
    const combinedBuf = Buffer.concat([skippedBuf, latin1EventBuf, utf8EventBuf]);
    const next = reducer(
      makeStateWith(makeStreamItem()),
      streamDataReceived({
        collectionUid: 'col1',
        itemUid: 'item1',
        seq: 2,
        timestamp: 3000,
        data: { data: null, dataBuffer: JSON.parse(JSON.stringify(combinedBuf)) },
        events: [
          {
            seq: 1,
            timestamp: 3000,
            data: 'data: café\n\n',
            byteOffset: skippedBuf.length,
            byteLength: latin1EventBuf.length
          },
          {
            seq: 2,
            timestamp: 3000,
            data: 'data: 🚀\n\n',
            byteOffset: skippedBuf.length + latin1EventBuf.length,
            byteLength: utf8EventBuf.length
          }
        ]
      })
    );

    const response = next.collections[0].items[0].response;
    expect(response.data).toHaveLength(2);
    expect(response.data[0]).toMatchObject({ type: 'incoming', seq: 1, timestamp: 3000, message: 'data: café\n\n' });
    // Preserves original Latin-1 0xe9 byte (`66e9 0a0a`) rather than UTF-8 `c3 a9`
    expect(response.data[0].messageHexdump).toContain('66e9 0a0a');
    expect(response.data[0].messageHexdump).not.toContain('c3a9');
    expect(response.data[1]).toMatchObject({ type: 'incoming', seq: 2, timestamp: 3000, message: 'data: 🚀\n\n' });
    expect(response.data[1].messageHexdump).toContain('f09f 9a80');
    expect(response.size).toBe(combinedBuf.length);
    expect(Buffer.from(response.dataBuffer).equals(combinedBuf)).toBe(true);
  });

  it('ignores streamDataReceived safely when item has no active response', () => {
    const item = { uid: 'item1', type: 'http-request', response: null };
    const next = reducer(
      makeStateWith(item),
      streamDataReceived({
        collectionUid: 'col1',
        itemUid: 'item1',
        seq: 1,
        timestamp: 1000,
        data: { data: 'data: hi\n\n', dataBuffer: Buffer.from('data: hi\n\n') }
      })
    );

    expect(next.collections[0].items[0].response).toBeNull();
  });
});
