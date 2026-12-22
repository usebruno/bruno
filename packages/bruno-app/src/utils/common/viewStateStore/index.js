import { openDB } from 'idb';

const DB_NAME = 'bruno-view-state';
const STORE = 'entries';
const DB_VERSION = 1;

export const VIEW_STATE_PREFIX = 'persisted::';

const memory = new Map();
const storedPrefixes = new Set();
const retainCounts = new Map();

let dbPromise = null;
let queue = Promise.resolve();

const getDb = () => {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        db.createObjectStore(STORE);
      }
    }).catch((error) => {
      console.warn('Failed to open the view state database', error);
      dbPromise = null;
      return null;
    });
  }
  return dbPromise;
};

const enqueue = (task) => {
  queue = queue.then(task).catch((error) => console.warn('Failed to update the view state database', error));
  return queue;
};

const getPrefixRange = (prefix) => IDBKeyRange.bound(prefix, `${prefix}￿`);

export const getViewState = (key) => memory.get(key);

export const setViewState = (key, value) => {
  memory.set(key, value);
};

export const deleteViewState = (key) => {
  memory.delete(key);
};

export const deleteViewStateByPrefix = (prefix) => {
  for (const key of memory.keys()) {
    if (key.startsWith(prefix)) memory.delete(key);
  }
  for (const storedPrefix of storedPrefixes) {
    if (storedPrefix.startsWith(prefix)) storedPrefixes.delete(storedPrefix);
  }
  enqueue(async () => {
    const db = await getDb();
    if (db) await db.delete(STORE, getPrefixRange(prefix));
  });
};

export const isViewStateLoaded = (prefix) => !storedPrefixes.has(prefix);

export const loadViewState = (prefix) =>
  enqueue(async () => {
    if (!storedPrefixes.has(prefix)) return;
    try {
      const db = await getDb();
      if (!db) return;
      const tx = db.transaction(STORE, 'readwrite');
      const range = getPrefixRange(prefix);
      const [keys, values] = await Promise.all([tx.store.getAllKeys(range), tx.store.getAll(range)]);
      keys.forEach((key, index) => {
        if (!memory.has(key)) memory.set(key, values[index]);
      });
      await tx.store.delete(range);
      await tx.done;
    } finally {
      storedPrefixes.delete(prefix);
    }
  });

const unloadViewState = (prefix) =>
  enqueue(async () => {
    const db = await getDb();
    if (!db || retainCounts.has(prefix)) return;
    const entries = [...memory].filter(([key]) => key.startsWith(prefix));
    if (!entries.length) return;
    storedPrefixes.add(prefix);
    const tx = db.transaction(STORE, 'readwrite');
    entries.forEach(([key, value]) => tx.store.put(value, key));
    await tx.done;
    entries.forEach(([key]) => memory.delete(key));
  });

export const retainViewState = (prefix) => {
  retainCounts.set(prefix, (retainCounts.get(prefix) || 0) + 1);
};

export const releaseViewState = (prefix) => {
  const count = (retainCounts.get(prefix) || 1) - 1;
  if (count > 0) {
    retainCounts.set(prefix, count);
    return;
  }
  retainCounts.delete(prefix);
  queueMicrotask(() => {
    if (!retainCounts.has(prefix)) unloadViewState(prefix);
  });
};
