/*
 * Stores the `persisted::` values of each tab.
 *
 * A tab's values stay in memory while its panel is on screen. When the panel unmounts
 * (e.g. switching to another tab), they move to IndexedDB. Showing the tab again moves them back.
 * If IndexedDB is not available, the values simply stay in memory.
 *
 * With "VS Code style" selected as the tab state storage, the values always stay in memory, like VS Code does.
 * Only undo history is limited: once the hidden tabs' undo history passes 20 MB,
 * it is dropped from the tabs shown longest ago.
 */
import { openDB } from 'idb';

const DB_NAME = 'bruno-indexdb-storage';
const STORE = 'entries';
const DB_VERSION = 1;
const MAX_UNDO_HISTORY_BYTES = 20 * 1024 * 1024;

// Keys with this prefix are stored here, every other key goes to localStorage.
export const INDEXDB_KEY_PREFIX = 'persisted::';

export const TAB_STATE_STORAGE = Object.freeze({
  INDEXEDDB: 'indexeddb',
  VSCODE: 'vscode'
});

const memory = new Map();
const storedPrefixes = new Set();
const retainCounts = new Map();
const hiddenScopeUndoBytes = new Map();

let dbPromise = null;
let queue = Promise.resolve();
let keepInMemory = false;

const openDb = async () => {
  try {
    return await openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        db.createObjectStore(STORE);
      },
      terminated() {
        dbPromise = null;
      }
    });
  } catch (error) {
    console.warn('Failed to open IndexedDB', error);
    dbPromise = null;
    return null;
  }
};

const getDb = () => {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (!dbPromise) dbPromise = openDb();
  return dbPromise;
};

// Runs IndexedDB tasks one at a time, in order. A failed task does not stop the next ones.
const enqueue = (task) => {
  queue = queue.then(task).catch((error) => {
    console.warn('Failed to run an IndexedDB task', error);
  });
  return queue;
};

const getPrefixRange = (prefix) => IDBKeyRange.bound(prefix, `${prefix}￿`);

const readStoredEntries = async (db, prefix) => {
  try {
    const range = getPrefixRange(prefix);
    const tx = db.transaction(STORE);
    const [keys, values] = await Promise.all([tx.store.getAllKeys(range), tx.store.getAll(range), tx.done]);
    return keys.map((key, index) => [key, values[index]]);
  } catch (error) {
    console.warn(`Failed to read IndexedDB keys "${prefix}"`, error);
    return [];
  }
};

const writeStoredEntries = async (db, entries) => {
  try {
    const tx = db.transaction(STORE, 'readwrite');
    entries.forEach(([key, value]) => tx.store.put(value, key));
    await tx.done;
    return true;
  } catch (error) {
    console.warn('Failed to write IndexedDB keys', error);
    return false;
  }
};

const deleteStoredEntries = async (db, prefix) => {
  try {
    await db.delete(STORE, getPrefixRange(prefix));
    return true;
  } catch (error) {
    console.warn(`Failed to delete IndexedDB keys "${prefix}"`, error);
    return false;
  }
};

/**
 * Read a value of a tab whose panel is on screen.
 * @param {string} key - The full `persisted::` key.
 * @returns {*} The value, or undefined if it is not set.
 */
export const getIndexdbValue = (key) => memory.get(key);

/**
 * Write a value of a tab whose panel is on screen. It moves to IndexedDB when the panel unmounts.
 * @param {string} key - The full `persisted::` key.
 * @param {*} value - The value to store.
 */
export const setIndexdbValue = (key, value) => {
  memory.set(key, value);
};

/**
 * Remove a value of a tab whose panel is on screen.
 * @param {string} key - The full `persisted::` key.
 */
export const removeIndexdbValue = (key) => {
  memory.delete(key);
};

/**
 * Remove every key that starts with the prefix, from memory and IndexedDB.
 * @param {string} prefix - The key prefix, e.g. `persisted::<tabUid>::`.
 */
export const removeIndexdbKeysByPrefix = (prefix) => {
  for (const key of memory.keys()) {
    if (key.startsWith(prefix)) memory.delete(key);
  }
  for (const storedPrefix of storedPrefixes) {
    if (storedPrefix.startsWith(prefix)) storedPrefixes.delete(storedPrefix);
  }
  for (const hiddenPrefix of hiddenScopeUndoBytes.keys()) {
    if (hiddenPrefix.startsWith(prefix)) hiddenScopeUndoBytes.delete(hiddenPrefix);
  }
  enqueue(async () => {
    const db = await getDb();
    if (db) await deleteStoredEntries(db, prefix);
  });
};

/**
 * Whether a tab's values are in memory, rather than in IndexedDB.
 * @param {string} prefix - The tab's prefix, `persisted::<tabUid>::`.
 * @returns {boolean} True if they are in memory.
 */
export const isIndexdbScopeLoaded = (prefix) => !storedPrefixes.has(prefix);

/**
 * Move a tab's values from IndexedDB back to memory.
 * @param {string} prefix - The tab's prefix, `persisted::<tabUid>::`.
 * @returns {Promise<void>} Resolves once loading is done, even if IndexedDB fails.
 */
export const loadIndexdbScope = (prefix) =>
  enqueue(async () => {
    if (!storedPrefixes.has(prefix)) return;
    const db = await getDb();
    if (db) {
      const entries = await readStoredEntries(db, prefix);
      entries.forEach(([key, value]) => {
        if (!memory.has(key)) memory.set(key, value);
      });
      await deleteStoredEntries(db, prefix);
    }
    storedPrefixes.delete(prefix);
  });

const unloadIndexdbScope = (prefix) =>
  enqueue(async () => {
    if (keepInMemory) return;
    const db = await getDb();
    if (!db || retainCounts.has(prefix)) return;
    const entries = [...memory].filter(([key]) => key.startsWith(prefix));
    if (!entries.length) return;
    storedPrefixes.add(prefix);
    if (await writeStoredEntries(db, entries)) {
      entries.forEach(([key]) => memory.delete(key));
      return;
    }
    // The write failed, so keep the values in memory and remove anything partly written.
    storedPrefixes.delete(prefix);
    await deleteStoredEntries(db, prefix);
  });

const getScopeEntries = (prefix) => [...memory].filter(([key]) => key.startsWith(prefix));

const getUndoHistoryBytes = (value) => {
  if (!value || !value.history) return 0;
  let bytes = 0;
  [...value.history.done, ...value.history.undone].forEach((event) => {
    (event.changes || []).forEach((change) => {
      change.text.forEach((line) => {
        bytes += 2 * line.length;
      });
    });
  });
  return bytes;
};

const dropUndoHistory = (prefix) => {
  getScopeEntries(prefix).forEach(([key, value]) => {
    if (value && value.history) memory.set(key, { ...value, history: null });
  });
  hiddenScopeUndoBytes.set(prefix, 0);
};

const limitUndoHistory = (prefix) => {
  const bytes = getScopeEntries(prefix).reduce((total, [, value]) => total + getUndoHistoryBytes(value), 0);
  hiddenScopeUndoBytes.delete(prefix);
  hiddenScopeUndoBytes.set(prefix, bytes);
  if (bytes > MAX_UNDO_HISTORY_BYTES) {
    dropUndoHistory(prefix);
    return;
  }
  let totalBytes = [...hiddenScopeUndoBytes.values()].reduce((total, value) => total + value, 0);
  for (const [hiddenPrefix, hiddenBytes] of hiddenScopeUndoBytes) {
    if (totalBytes <= MAX_UNDO_HISTORY_BYTES) break;
    if (!hiddenBytes) continue;
    dropUndoHistory(hiddenPrefix);
    totalBytes -= hiddenBytes;
  }
};

/**
 * Switch between keeping every tab's values in memory (VS Code style) and moving hidden tabs' values to IndexedDB.
 * Switching clears all values from memory and IndexedDB, so the new mode starts fresh.
 * @param {boolean} enabled - True to keep the values in memory.
 */
export const setKeepInMemory = (enabled) => {
  if (enabled === keepInMemory) return;
  keepInMemory = enabled;
  removeIndexdbKeysByPrefix(INDEXDB_KEY_PREFIX);
};

/**
 * Mark a tab's panel as on screen, so its values stay in memory.
 * @param {string} prefix - The tab's prefix, `persisted::<tabUid>::`.
 */
export const retainIndexdbScope = (prefix) => {
  retainCounts.set(prefix, (retainCounts.get(prefix) || 0) + 1);
  hiddenScopeUndoBytes.delete(prefix);
};

/**
 * Mark a tab's panel as unmounted. Once no panel holds it, its values move to IndexedDB,
 * or with "VS Code style" selected, its undo history counts toward the 20 MB limit.
 * @param {string} prefix - The tab's prefix, `persisted::<tabUid>::`.
 */
export const releaseIndexdbScope = (prefix) => {
  const count = (retainCounts.get(prefix) || 1) - 1;
  if (count > 0) {
    retainCounts.set(prefix, count);
    return;
  }
  retainCounts.delete(prefix);
  // Wait a microtask, so a panel that unmounts and mounts again in the same render keeps its values in memory.
  queueMicrotask(() => {
    if (retainCounts.has(prefix)) return;
    if (keepInMemory) {
      limitUndoHistory(prefix);
    } else {
      unloadIndexdbScope(prefix);
    }
  });
};
