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
  await store.loadViewState('persisted::flush::');
};

const getStoredEntries = async () => {
  const db = await openDB('bruno-view-state');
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

describe('viewStateStore', () => {
  it('keeps a retained scope in memory only', async () => {
    store.retainViewState(TAB_A);
    store.setViewState(`${TAB_A}scroll`, 120);
    await flushStore();

    expect(store.getViewState(`${TAB_A}scroll`)).toBe(120);
    expect(store.isViewStateLoaded(TAB_A)).toBe(true);
    expect(await getStoredEntries()).toEqual({});
  });

  it('moves a released scope from memory to IndexedDB', async () => {
    store.retainViewState(TAB_A);
    store.setViewState(`${TAB_A}scroll`, 120);
    store.setViewState(`${TAB_B}scroll`, 40);
    store.releaseViewState(TAB_A);
    await flushStore();

    expect(store.getViewState(`${TAB_A}scroll`)).toBeUndefined();
    expect(store.isViewStateLoaded(TAB_A)).toBe(false);
    expect(await getStoredEntries()).toEqual({ [`${TAB_A}scroll`]: 120 });
    expect(store.getViewState(`${TAB_B}scroll`)).toBe(40);
  });

  it('moves a scope back from IndexedDB to memory on load', async () => {
    store.retainViewState(TAB_A);
    store.setViewState(`${TAB_A}scroll`, 120);
    store.releaseViewState(TAB_A);
    await flushStore();
    expect(await getStoredEntries()).toEqual({ [`${TAB_A}scroll`]: 120 });

    store.retainViewState(TAB_A);
    await store.loadViewState(TAB_A);

    expect(store.getViewState(`${TAB_A}scroll`)).toBe(120);
    expect(store.isViewStateLoaded(TAB_A)).toBe(true);
    expect(await getStoredEntries()).toEqual({});
  });

  it('keeps a scope in memory when it is retained again before the release is processed', async () => {
    store.retainViewState(TAB_A);
    store.setViewState(`${TAB_A}scroll`, 120);
    store.releaseViewState(TAB_A);
    store.retainViewState(TAB_A);
    await flushStore();

    expect(store.getViewState(`${TAB_A}scroll`)).toBe(120);
    expect(store.isViewStateLoaded(TAB_A)).toBe(true);
    expect(await getStoredEntries()).toEqual({});
  });

  it('loads the values of a scope that is still being moved to IndexedDB', async () => {
    store.deleteViewStateByPrefix(TAB_B);
    await flushStore();

    store.retainViewState(TAB_A);
    store.setViewState(`${TAB_A}scroll`, 120);
    store.releaseViewState(TAB_A);
    for (let tick = 0; tick < 100 && store.isViewStateLoaded(TAB_A); tick++) {
      await Promise.resolve();
    }
    expect(store.isViewStateLoaded(TAB_A)).toBe(false);
    expect(store.getViewState(`${TAB_A}scroll`)).toBe(120);

    store.retainViewState(TAB_A);
    await store.loadViewState(TAB_A);

    expect(store.getViewState(`${TAB_A}scroll`)).toBe(120);
    expect(store.isViewStateLoaded(TAB_A)).toBe(true);
    expect(await getStoredEntries()).toEqual({});
  });

  it('does not touch IndexedDB for a released scope without entries', async () => {
    store.retainViewState(TAB_A);
    store.releaseViewState(TAB_A);
    await flushStore();

    expect(store.isViewStateLoaded(TAB_A)).toBe(true);
    expect(await getStoredEntries()).toEqual({});
  });

  it('deletes a scope from memory and IndexedDB', async () => {
    store.retainViewState(TAB_A);
    store.setViewState(`${TAB_A}scroll`, 120);
    store.releaseViewState(TAB_A);
    store.setViewState(`${TAB_B}scroll`, 40);
    await flushStore();
    expect(await getStoredEntries()).toEqual({ [`${TAB_A}scroll`]: 120 });

    store.deleteViewStateByPrefix(TAB_A);
    store.deleteViewStateByPrefix(TAB_B);
    await flushStore();

    expect(store.isViewStateLoaded(TAB_A)).toBe(true);
    expect(store.getViewState(`${TAB_B}scroll`)).toBeUndefined();
    expect(await getStoredEntries()).toEqual({});
  });

  it('keeps structured values such as CodeMirror history intact through a move', async () => {
    const editorState = { cursor: { line: 3, ch: 2 }, history: { done: [{ changes: [{ text: ['a'] }] }], undone: [] }, scrollY: 900 };
    store.retainViewState(TAB_A);
    store.setViewState(`${TAB_A}codeeditor::doc`, editorState);
    store.releaseViewState(TAB_A);
    await flushStore();
    expect(store.getViewState(`${TAB_A}codeeditor::doc`)).toBeUndefined();

    store.retainViewState(TAB_A);
    await store.loadViewState(TAB_A);

    expect(store.getViewState(`${TAB_A}codeeditor::doc`)).toEqual(editorState);
  });
});
