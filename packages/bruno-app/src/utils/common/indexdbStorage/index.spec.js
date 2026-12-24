import v8 from 'node:v8';

if (typeof global.structuredClone === 'undefined') {
  global.structuredClone = (value) => v8.deserialize(v8.serialize(value));
}

require('fake-indexeddb/auto');
const { IDBFactory } = require('fake-indexeddb');
const { openDB } = require('idb');

const TAB_A = 'persisted::tab-a::';
const TAB_B = 'persisted::tab-b::';

let store;

const flushStore = async () => {
  await Promise.resolve();
  await store.loadIndexdbScope('persisted::flush::');
};

const getStoredEntries = async () => {
  const db = await openDB('bruno-indexdb-storage');
  const entries = {};
  if (db.objectStoreNames.contains('entries')) {
    const keys = await db.getAllKeys('entries');
    const values = await db.getAll('entries');
    keys.forEach((key, index) => {
      entries[key] = values[index];
    });
  }
  db.close();
  return entries;
};

beforeEach(() => {
  global.indexedDB = new IDBFactory();
  jest.isolateModules(() => {
    store = require('./index');
  });
});

describe('indexdbStorage', () => {
  it('keeps a retained scope in memory only', async () => {
    store.retainIndexdbScope(TAB_A);
    store.setIndexdbValue(`${TAB_A}scroll`, 120);
    await flushStore();

    expect(store.getIndexdbValue(`${TAB_A}scroll`)).toBe(120);
    expect(store.isIndexdbScopeLoaded(TAB_A)).toBe(true);
    expect(await getStoredEntries()).toEqual({});
  });

  it('moves a released scope from memory to IndexedDB', async () => {
    store.retainIndexdbScope(TAB_A);
    store.setIndexdbValue(`${TAB_A}scroll`, 120);
    store.setIndexdbValue(`${TAB_B}scroll`, 40);
    store.releaseIndexdbScope(TAB_A);
    await flushStore();

    expect(store.getIndexdbValue(`${TAB_A}scroll`)).toBeUndefined();
    expect(store.isIndexdbScopeLoaded(TAB_A)).toBe(false);
    expect(await getStoredEntries()).toEqual({ [`${TAB_A}scroll`]: 120 });
    expect(store.getIndexdbValue(`${TAB_B}scroll`)).toBe(40);
  });

  it('moves a scope back from IndexedDB to memory on load', async () => {
    store.retainIndexdbScope(TAB_A);
    store.setIndexdbValue(`${TAB_A}scroll`, 120);
    store.releaseIndexdbScope(TAB_A);
    await flushStore();
    expect(await getStoredEntries()).toEqual({ [`${TAB_A}scroll`]: 120 });

    store.retainIndexdbScope(TAB_A);
    await store.loadIndexdbScope(TAB_A);

    expect(store.getIndexdbValue(`${TAB_A}scroll`)).toBe(120);
    expect(store.isIndexdbScopeLoaded(TAB_A)).toBe(true);
    expect(await getStoredEntries()).toEqual({});
  });

  it('keeps a scope in memory when it is retained again before the release is processed', async () => {
    store.retainIndexdbScope(TAB_A);
    store.setIndexdbValue(`${TAB_A}scroll`, 120);
    store.releaseIndexdbScope(TAB_A);
    store.retainIndexdbScope(TAB_A);
    await flushStore();

    expect(store.getIndexdbValue(`${TAB_A}scroll`)).toBe(120);
    expect(store.isIndexdbScopeLoaded(TAB_A)).toBe(true);
    expect(await getStoredEntries()).toEqual({});
  });

  it('loads the values of a scope that is still being moved to IndexedDB', async () => {
    store.removeIndexdbKeysByPrefix(TAB_B);
    await flushStore();

    store.retainIndexdbScope(TAB_A);
    store.setIndexdbValue(`${TAB_A}scroll`, 120);
    store.releaseIndexdbScope(TAB_A);
    for (let tick = 0; tick < 100 && store.isIndexdbScopeLoaded(TAB_A); tick++) {
      await Promise.resolve();
    }
    expect(store.isIndexdbScopeLoaded(TAB_A)).toBe(false);
    expect(store.getIndexdbValue(`${TAB_A}scroll`)).toBe(120);

    store.retainIndexdbScope(TAB_A);
    await store.loadIndexdbScope(TAB_A);

    expect(store.getIndexdbValue(`${TAB_A}scroll`)).toBe(120);
    expect(store.isIndexdbScopeLoaded(TAB_A)).toBe(true);
    expect(await getStoredEntries()).toEqual({});
  });

  it('does not touch IndexedDB for a released scope without entries', async () => {
    store.retainIndexdbScope(TAB_A);
    store.releaseIndexdbScope(TAB_A);
    await flushStore();

    expect(store.isIndexdbScopeLoaded(TAB_A)).toBe(true);
    expect(await getStoredEntries()).toEqual({});
  });

  it('deletes a scope from memory and IndexedDB', async () => {
    store.retainIndexdbScope(TAB_A);
    store.setIndexdbValue(`${TAB_A}scroll`, 120);
    store.releaseIndexdbScope(TAB_A);
    store.setIndexdbValue(`${TAB_B}scroll`, 40);
    await flushStore();
    expect(await getStoredEntries()).toEqual({ [`${TAB_A}scroll`]: 120 });

    store.removeIndexdbKeysByPrefix(TAB_A);
    store.removeIndexdbKeysByPrefix(TAB_B);
    await flushStore();

    expect(store.isIndexdbScopeLoaded(TAB_A)).toBe(true);
    expect(store.getIndexdbValue(`${TAB_B}scroll`)).toBeUndefined();
    expect(await getStoredEntries()).toEqual({});
  });

  it('keeps structured values such as CodeMirror history intact through a move', async () => {
    const editorState = { cursor: { line: 3, ch: 2 }, history: { done: [{ changes: [{ text: ['a'] }] }], undone: [] }, scrollY: 900 };
    store.retainIndexdbScope(TAB_A);
    store.setIndexdbValue(`${TAB_A}codeeditor::doc`, editorState);
    store.releaseIndexdbScope(TAB_A);
    await flushStore();
    expect(store.getIndexdbValue(`${TAB_A}codeeditor::doc`)).toBeUndefined();

    store.retainIndexdbScope(TAB_A);
    await store.loadIndexdbScope(TAB_A);

    expect(store.getIndexdbValue(`${TAB_A}codeeditor::doc`)).toEqual(editorState);
  });
});

describe('indexdbStorage with VS Code-style tab state', () => {
  const MB = 1024 * 1024;
  const TAB_C = 'persisted::tab-c::';
  const EDITOR_KEY = 'codeeditor::doc';

  const makeEditorState = (undoBytes) => ({
    cursor: { line: 3, ch: 2 },
    scrollY: 900,
    history: { done: [{ changes: [{ text: ['x'.repeat(undoBytes / 2)] }] }], undone: [] }
  });

  const hideTab = (prefix, undoBytes) => {
    store.retainIndexdbScope(prefix);
    store.setIndexdbValue(`${prefix}${EDITOR_KEY}`, makeEditorState(undoBytes));
    store.releaseIndexdbScope(prefix);
  };

  it('clears memory and IndexedDB when the mode is switched', async () => {
    store.retainIndexdbScope(TAB_A);
    store.setIndexdbValue(`${TAB_A}scroll`, 120);
    store.releaseIndexdbScope(TAB_A);
    store.setIndexdbValue(`${TAB_B}scroll`, 40);
    await flushStore();
    expect(await getStoredEntries()).toEqual({ [`${TAB_A}scroll`]: 120 });

    store.setKeepInMemory(true);
    await flushStore();

    expect(store.isIndexdbScopeLoaded(TAB_A)).toBe(true);
    expect(store.getIndexdbValue(`${TAB_A}scroll`)).toBeUndefined();
    expect(store.getIndexdbValue(`${TAB_B}scroll`)).toBeUndefined();
    expect(await getStoredEntries()).toEqual({});

    store.setIndexdbValue(`${TAB_B}scroll`, 40);
    store.setKeepInMemory(false);
    await flushStore();

    expect(store.getIndexdbValue(`${TAB_B}scroll`)).toBeUndefined();
  });

  it('keeps a released scope in memory', async () => {
    store.setKeepInMemory(true);
    store.retainIndexdbScope(TAB_A);
    store.setIndexdbValue(`${TAB_A}scroll`, 120);
    store.releaseIndexdbScope(TAB_A);
    await flushStore();

    expect(store.getIndexdbValue(`${TAB_A}scroll`)).toBe(120);
    expect(store.isIndexdbScopeLoaded(TAB_A)).toBe(true);
    expect(await getStoredEntries()).toEqual({});
  });

  it('drops the undo history of the tab shown longest ago once hidden tabs pass 20 MB', async () => {
    store.setKeepInMemory(true);
    hideTab(TAB_A, 8 * MB);
    hideTab(TAB_B, 8 * MB);
    await flushStore();
    expect(store.getIndexdbValue(`${TAB_A}${EDITOR_KEY}`).history).not.toBeNull();

    hideTab(TAB_C, 8 * MB);
    await flushStore();

    expect(store.getIndexdbValue(`${TAB_A}${EDITOR_KEY}`)).toEqual({ ...makeEditorState(8 * MB), history: null });
    expect(store.getIndexdbValue(`${TAB_B}${EDITOR_KEY}`)).toEqual(makeEditorState(8 * MB));
    expect(store.getIndexdbValue(`${TAB_C}${EDITOR_KEY}`)).toEqual(makeEditorState(8 * MB));
  });

  it('drops the undo history of a tab that alone passes 20 MB', async () => {
    store.setKeepInMemory(true);
    hideTab(TAB_A, 8 * MB);
    hideTab(TAB_B, 21 * MB);
    await flushStore();

    expect(store.getIndexdbValue(`${TAB_A}${EDITOR_KEY}`)).toEqual(makeEditorState(8 * MB));
    expect(store.getIndexdbValue(`${TAB_B}${EDITOR_KEY}`)).toEqual({ ...makeEditorState(21 * MB), history: null });
  });

  it('does not count the undo history of a tab that is on screen', async () => {
    store.setKeepInMemory(true);
    hideTab(TAB_A, 12 * MB);
    await flushStore();
    store.retainIndexdbScope(TAB_A);
    hideTab(TAB_B, 12 * MB);
    await flushStore();

    expect(store.getIndexdbValue(`${TAB_A}${EDITOR_KEY}`)).toEqual(makeEditorState(12 * MB));
    expect(store.getIndexdbValue(`${TAB_B}${EDITOR_KEY}`)).toEqual(makeEditorState(12 * MB));
  });
});
