jest.mock('nanoid', () => ({
  customAlphabet: () => () => 'mock-uid'
}));

jest.mock('@usebruno/schema', () => ({
  collectionSchema: { validate: () => Promise.resolve() },
  environmentSchema: { validate: () => Promise.resolve() },
  itemSchema: { validate: () => Promise.resolve() }
}));

import reducer, {
  brunoConfigUpdateEvent,
  collectionAddFileEvent,
  collectionChangeFileEvent,
  collectionLoadedFromTree,
  updateCollectionDocs,
  updateCollectionHeader,
  updateCollectionProxy
} from 'providers/ReduxStore/slices/collections';

const COLLECTION_UID = 'col-1';
const COLLECTION_PATH = '/tmp/collection-1';
const DOCS = 'Saved collection description';
const PARAM = { uid: 'var-1', name: 'baseUrl', value: 'https://example.com', enabled: true };

const makeRoot = ({ docs = '', vars = [], headers = [] } = {}) => ({
  docs,
  request: {
    headers,
    auth: { mode: 'none' },
    script: { req: '', res: '' },
    vars: { req: vars, res: [] },
    tests: ''
  }
});

const makeState = ({ root = makeRoot(), brunoConfig = { name: 'demo', version: '1' }, items = [] } = {}) => ({
  collections: [
    {
      uid: COLLECTION_UID,
      pathname: COLLECTION_PATH,
      format: 'bru',
      root,
      draft: null,
      brunoConfig,
      items,
      environments: []
    }
  ]
});

const getCollection = (state) => state.collections[0];

// What Collection Settings renders: the draft root shadows the saved root.
const visibleRoot = (collection) => collection.draft?.root || collection.root;

const rootFileEvent = (data, event = collectionChangeFileEvent) => event({
  file: {
    meta: { collectionUid: COLLECTION_UID, pathname: `${COLLECTION_PATH}/collection.bru`, collectionRoot: true },
    data
  }
});

describe('collection root arriving from disk (file watcher / sync) vs open settings draft', () => {
  it('refreshes a clean draft so saved docs and vars do not disappear', () => {
    // Tab open with a draft cloned before the values were saved/synced to disk,
    // but with no unsaved edits of its own.
    let state = makeState();
    state = reducer(state, updateCollectionDocs({ collectionUid: COLLECTION_UID, docs: '' }));
    expect(getCollection(state).draft.root.docs).toBe('');

    state = reducer(state, rootFileEvent(makeRoot({ docs: DOCS, vars: [PARAM] })));

    const collection = getCollection(state);
    expect(collection.draft).toBeNull();
    expect(visibleRoot(collection).docs).toBe(DOCS);
    expect(visibleRoot(collection).request.vars.req).toEqual([PARAM]);
  });

  it('does the same on the add-file path (collection re-open / remount)', () => {
    let state = makeState();
    state = reducer(state, updateCollectionDocs({ collectionUid: COLLECTION_UID, docs: '' }));

    state = reducer(state, rootFileEvent(makeRoot({ docs: DOCS, vars: [PARAM] }), collectionAddFileEvent));

    const collection = getCollection(state);
    expect(collection.draft).toBeNull();
    expect(visibleRoot(collection).docs).toBe(DOCS);
    expect(visibleRoot(collection).request.vars.req).toEqual([PARAM]);
  });

  it('keeps unsaved edits in other fields while refreshing docs and vars from disk', () => {
    const header = { uid: 'header-1', name: 'X-Trace', value: 'on', enabled: true };
    let state = makeState({ root: makeRoot({ headers: [header] }) });
    state = reducer(state, updateCollectionHeader({
      collectionUid: COLLECTION_UID,
      header: { ...header, value: 'off' }
    }));

    state = reducer(state, rootFileEvent(makeRoot({ docs: DOCS, vars: [PARAM], headers: [header] })));

    const collection = getCollection(state);
    expect(collection.root.docs).toBe(DOCS);
    expect(visibleRoot(collection).docs).toBe(DOCS);
    expect(visibleRoot(collection).request.vars.req).toEqual([PARAM]);
    // the unsaved header edit is still the user's to save or discard
    expect(visibleRoot(collection).request.headers[0].value).toBe('off');
  });

  it('keeps an unsaved docs edit while refreshing vars from disk', () => {
    let state = makeState();
    state = reducer(state, updateCollectionDocs({ collectionUid: COLLECTION_UID, docs: 'work in progress' }));

    state = reducer(state, rootFileEvent(makeRoot({ docs: DOCS, vars: [PARAM] })));

    const collection = getCollection(state);
    expect(visibleRoot(collection).docs).toBe('work in progress');
    expect(visibleRoot(collection).request.vars.req).toEqual([PARAM]);
  });

  it('drops the draft when it already matches what is on disk (own save echo)', () => {
    let state = makeState();
    state = reducer(state, updateCollectionDocs({ collectionUid: COLLECTION_UID, docs: DOCS }));

    // watcher re-parse regenerates row uids; that alone must not keep the draft alive
    state = reducer(state, rootFileEvent(makeRoot({ docs: DOCS, vars: [{ ...PARAM, uid: 'var-2' }] })));

    expect(getCollection(state).draft).toBeNull();
    expect(visibleRoot(getCollection(state)).docs).toBe(DOCS);
  });

  it('replaces the root when no draft is open', () => {
    const state = reducer(makeState(), rootFileEvent(makeRoot({ docs: DOCS, vars: [PARAM] })));

    const collection = getCollection(state);
    expect(collection.draft).toBeNull();
    expect(collection.root.docs).toBe(DOCS);
    expect(collection.root.request.vars.req).toEqual([PARAM]);
  });

  it('refreshes a clean draft on tree reload', () => {
    let state = makeState();
    state = reducer(state, updateCollectionDocs({ collectionUid: COLLECTION_UID, docs: '' }));

    state = reducer(state, collectionLoadedFromTree({
      collectionUid: COLLECTION_UID,
      tree: { items: [], environments: [], root: makeRoot({ docs: DOCS, vars: [PARAM] }) }
    }));

    const collection = getCollection(state);
    expect(collection.draft).toBeNull();
    expect(visibleRoot(collection).docs).toBe(DOCS);
    expect(visibleRoot(collection).request.vars.req).toEqual([PARAM]);
  });

  it('refreshes a clean folder draft when folder.bru changes on disk', () => {
    const folder = {
      uid: 'folder-1',
      type: 'folder',
      name: 'folder',
      pathname: `${COLLECTION_PATH}/folder`,
      root: makeRoot(),
      draft: makeRoot(),
      items: []
    };
    const state = reducer(makeState({ items: [folder] }), collectionChangeFileEvent({
      file: {
        meta: { collectionUid: COLLECTION_UID, pathname: `${COLLECTION_PATH}/folder/folder.bru`, folderRoot: true },
        data: makeRoot({ docs: DOCS, vars: [PARAM] })
      }
    }));

    const updatedFolder = getCollection(state).items[0];
    expect(updatedFolder.draft).toBeNull();
    expect(updatedFolder.root.docs).toBe(DOCS);
    expect(updatedFolder.root.request.vars.req).toEqual([PARAM]);
  });
});

describe('bruno config arriving from disk vs open settings draft', () => {
  it('refreshes a clean config draft so synced config is visible', () => {
    let state = makeState({ brunoConfig: { name: 'demo', version: '1', proxy: { enabled: false } } });
    // touching the proxy field clones a draft, but the value matches the saved
    // config, so nothing is actually unsaved
    state = reducer(state, updateCollectionProxy({
      collectionUid: COLLECTION_UID,
      proxy: { enabled: false }
    }));

    const syncedConfig = {
      name: 'demo',
      version: '1',
      proxy: { enabled: false },
      openapi: [{ sourceUrl: 'spec.yml', lastSyncDate: '2026-12-28' }]
    };
    state = reducer(state, brunoConfigUpdateEvent({ collectionUid: COLLECTION_UID, brunoConfig: syncedConfig }));

    const collection = getCollection(state);
    expect(collection.brunoConfig).toEqual(syncedConfig);
    expect(collection.draft?.brunoConfig).toBeUndefined();
  });

  it('keeps an unsaved proxy edit while refreshing synced config fields', () => {
    const proxy = { enabled: true, hostname: 'proxy.local', port: 8080 };
    let state = makeState({ brunoConfig: { name: 'demo', version: '1', proxy: { enabled: false } } });
    state = reducer(state, updateCollectionProxy({ collectionUid: COLLECTION_UID, proxy }));

    const syncedConfig = {
      name: 'demo',
      version: '1',
      proxy: { enabled: false },
      openapi: [{ sourceUrl: 'spec.yml', lastSyncDate: '2026-12-28' }]
    };
    state = reducer(state, brunoConfigUpdateEvent({ collectionUid: COLLECTION_UID, brunoConfig: syncedConfig }));

    const collection = getCollection(state);
    expect(collection.brunoConfig.openapi).toEqual(syncedConfig.openapi);
    expect(collection.draft.brunoConfig.proxy).toEqual(proxy);
    expect(collection.draft.brunoConfig.openapi).toEqual(syncedConfig.openapi);
  });
});
