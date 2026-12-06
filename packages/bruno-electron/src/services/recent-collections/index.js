const { createHash } = require('node:crypto');
const path = require('node:path');
const { getStatements, transaction } = require('../sqlite');
const { transientManager } = require('../transient');
const { toPathKey } = require('../../utils/path-keys');

// Recents keeps at most this many collections.
const MAX_RECENT_COLLECTIONS = 50;
// Longer names are cut to this length before they are stored.
const MAX_COLLECTION_NAME_LENGTH = 256;

// The Windows or POSIX path functions, matching the platform Bruno runs on.
const getPlatformPath = () => (process.platform === 'win32' ? path.win32 : path.posix);

// The name to store, cut to the maximum length, or null when there is no usable name.
const toStoredName = (value) => (typeof value === 'string' && value.trim() !== '' ? value.slice(0, MAX_COLLECTION_NAME_LENGTH) : null);

// The row id for a folder: the SHA-256 of its path key, so every spelling of one folder shares a row.
const pathKeyToId = (pathKey) => createHash('sha256').update(pathKey).digest('hex');

// The resolved path and row id of a collection folder, or null for a path Recents never stores.
const toPathAndId = (value) => {
  const platformPath = getPlatformPath();
  if (typeof value !== 'string' || !platformPath.isAbsolute(value)) {
    return null;
  }
  const resolvedPath = platformPath.resolve(value);
  const key = toPathKey(resolvedPath);
  const transientKey = toPathKey(platformPath.resolve(transientManager.getRootDirectory()));
  if (key === transientKey || key.startsWith(`${transientKey}${platformPath.sep}`)) {
    return null;
  }
  return { path: resolvedPath, id: pathKeyToId(key) };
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

// Records that the given collections were opened or closed, putting them on top in the order given.
const recordEvent = (collections, lastEvent) => writeInTransaction('recordEvent', (statements) => {
  const uniqueEntries = new Map();
  collections.forEach((collection) => {
    const entry = toPathAndId(collection.path);
    if (entry && !uniqueEntries.has(entry.id)) {
      uniqueEntries.set(entry.id, { ...entry, name: toStoredName(collection.name) });
    }
  });
  const newestStoredTime = statements.execute('get_newest_recent_collection_time', {}).updatedAt ?? 0;
  const firstEntryTime = Math.max(Date.now(), newestStoredTime + 1) + uniqueEntries.size - 1;
  [...uniqueEntries.values()].forEach((entry, index) => {
    statements.execute('upsert_recent_collection', {
      id: entry.id,
      path: entry.path,
      name: entry.name,
      folder_name: getPlatformPath().basename(entry.path) || entry.path,
      updated_at: firstEntryTime - index,
      last_event: lastEvent
    });
  });
  statements.execute('delete_recent_collections_over_limit', { max_rows: MAX_RECENT_COLLECTIONS });
  return uniqueEntries.size > 0;
});

// Removes the rows of the given folders and returns whether any of them existed.
const remove = (paths) => writeInTransaction('remove', (statements) => {
  let hasChanged = false;
  paths.forEach((value) => {
    const entry = toPathAndId(value);
    if (entry && statements.execute('delete_recent_collection', { id: entry.id }).changes > 0) {
      hasChanged = true;
    }
  });
  return hasChanged;
});

// Moves a row to the folder its collection moved to, keeping its name, time and place.
const updatePath = (fromPath, toPath) => writeInTransaction('updatePath', (statements) => {
  const from = toPathAndId(fromPath);
  const to = toPathAndId(toPath);
  if (!from || !to) {
    return false;
  }
  return statements.execute('update_recent_collection_path', { from_id: from.id, to_id: to.id, to_path: to.path }).changes > 0;
});

// Changes the name shown for a folder's row.
const updateName = (collectionPath, name) => writeInTransaction('updateName', (statements) => {
  const entry = toPathAndId(collectionPath);
  const nextName = toStoredName(name);
  if (!entry || !nextName) {
    return false;
  }
  return statements.execute('update_recent_collection_name', { id: entry.id, name: nextName }).changes > 0;
});

module.exports = {
  list,
  recordEvent,
  remove,
  updatePath,
  updateName
};
