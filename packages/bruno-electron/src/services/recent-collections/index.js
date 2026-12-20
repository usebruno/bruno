const path = require('node:path');
const { getStatements, transaction } = require('../sqlite');
const { transientManager } = require('../transient');
const { toPathKey } = require('../../utils/path-keys');

// Recents keeps at most this many collections.
const MAX_RECENT_COLLECTIONS = 50;
// Longer names are cut to this length before they are stored.
const MAX_COLLECTION_NAME_LENGTH = 256;

// The Windows or POSIX path functions, matching the platform Bruno runs on.
const getPathApi = () => (process.platform === 'win32' ? path.win32 : path.posix);

// The name to store, cut to the maximum length, or null when there is no usable name.
const toStoredName = (value) => (typeof value === 'string' && value.trim() !== '' ? value.slice(0, MAX_COLLECTION_NAME_LENGTH) : null);

// The resolved and normalized paths of a collection folder, or null for a path Recents never stores.
// Spellings of the same folder share a normalized path, ignoring case only on Windows.
const toStoredPaths = (value) => {
  const pathApi = getPathApi();
  if (typeof value !== 'string' || !pathApi.isAbsolute(value)) {
    return null;
  }
  const resolvedPath = pathApi.resolve(value);
  const normalizedPath = toPathKey(resolvedPath);
  const normalizedTransientRoot = toPathKey(pathApi.resolve(transientManager.getRootDirectory()));
  if (normalizedPath === normalizedTransientRoot || normalizedPath.startsWith(`${normalizedTransientRoot}${pathApi.sep}`)) {
    return null;
  }
  return { path: resolvedPath, normalizedPath };
};

// Runs a write in one transaction and returns whether it changed anything; a failure is logged and returns false.
const writeInTransaction = (action, change) => {
  try {
    let hasChanged = false;
    transaction(() => {
      hasChanged = change(getStatements());
    });
    return hasChanged;
  } catch (error) {
    console.error(`[recent-collections] ${action} failed:`, error);
    return false;
  }
};

// The recent collections, newest first.
const list = () => getStatements().execute('list_recent_collections', { max_rows: MAX_RECENT_COLLECTIONS });

// Records the given collections as the newest rows, in the order given, writing their time to the given column with the given upsert.
const recordAsNewest = (action, statementName, timeColumn, collections) => writeInTransaction(action, (statements) => {
  const uniqueEntries = new Map();
  collections.forEach((collection) => {
    const entry = toStoredPaths(collection.path);
    if (entry && !uniqueEntries.has(entry.normalizedPath)) {
      uniqueEntries.set(entry.normalizedPath, { ...entry, name: toStoredName(collection.name) });
    }
  });
  const now = Date.now();
  const newestStoredTime = statements.execute('get_newest_recent_collection_time', {}).newestTime ?? 0;
  const firstEntryTime = Math.max(now, newestStoredTime + 1) + uniqueEntries.size - 1;
  [...uniqueEntries.values()].forEach((entry, index) => {
    statements.execute(statementName, {
      path_normalized: entry.normalizedPath,
      path: entry.path,
      name: entry.name,
      folder_name: getPathApi().basename(entry.path) || entry.path,
      [timeColumn]: firstEntryTime - index,
      now
    });
  });
  statements.execute('delete_recent_collections_over_limit', { max_rows: MAX_RECENT_COLLECTIONS });
  return uniqueEntries.size > 0;
});

// Records that the given collections were opened, putting them on top in the order given.
const recordOpened = (collections) => recordAsNewest('recordOpened', 'upsert_opened_recent_collection', 'opened_at', collections);

// Records that the given collections were removed from a workspace, putting them on top in the order given.
const recordRemoved = (collections) => recordAsNewest('recordRemoved', 'upsert_removed_recent_collection', 'removed_at', collections);

// Removes the rows of the given folders and returns whether any of them existed.
const remove = (paths) => writeInTransaction('remove', (statements) => {
  let hasChanged = false;
  paths.forEach((value) => {
    const entry = toStoredPaths(value);
    if (entry && statements.execute('delete_recent_collection', { path_normalized: entry.normalizedPath }).changes > 0) {
      hasChanged = true;
    }
  });
  return hasChanged;
});

// Moves a row to the folder its collection moved to, keeping its name, its opened and removed times and its place.
const updatePath = (fromPath, toPath) => writeInTransaction('updatePath', (statements) => {
  const from = toStoredPaths(fromPath);
  const to = toStoredPaths(toPath);
  if (!from || !to) {
    return false;
  }
  return statements.execute('update_recent_collection_path', {
    from_path_normalized: from.normalizedPath,
    to_path_normalized: to.normalizedPath,
    to_path: to.path,
    now: Date.now()
  }).changes > 0;
});

// Changes the name shown for a folder's row.
const updateName = (collectionPath, name) => writeInTransaction('updateName', (statements) => {
  const entry = toStoredPaths(collectionPath);
  const nextName = toStoredName(name);
  if (!entry || !nextName) {
    return false;
  }
  return statements.execute('update_recent_collection_name', { path_normalized: entry.normalizedPath, name: nextName, now: Date.now() }).changes > 0;
});

module.exports = {
  list,
  recordOpened,
  recordRemoved,
  remove,
  updatePath,
  updateName
};
