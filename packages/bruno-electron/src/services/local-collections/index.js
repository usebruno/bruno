const path = require('node:path');
const { getStatements, transaction } = require('../sqlite');
const { isAbsolutePath, toResolvedPathKey } = require('../../utils/path-keys');

const MAX_LOCAL_COLLECTIONS = 10000;

const isUsableName = (value) => typeof value === 'string' && value.trim() !== '';

const toStoredCollection = (collection) => {
  if (!isAbsolutePath(collection?.path)) {
    return null;
  }
  return {
    path_normalized: toResolvedPathKey(collection.path),
    path: collection.path,
    name: isUsableName(collection.name) ? collection.name : path.basename(collection.path) || collection.path,
    modified_at: Number.isFinite(collection.mtime) && collection.mtime > 0 ? Math.floor(collection.mtime) : 0
  };
};

const writeOrLog = (action, write) => {
  try {
    write();
  } catch (error) {
    console.error(`[local-collections] ${action} failed:`, error);
  }
};

const list = () => {
  try {
    return getStatements().execute('list_local_collections', { max_rows: MAX_LOCAL_COLLECTIONS });
  } catch (error) {
    console.error('[local-collections] list failed:', error);
    return [];
  }
};

const replace = (collections) => writeOrLog('replace', () => {
  const storedCollections = collections.map(toStoredCollection).filter(Boolean).slice(0, MAX_LOCAL_COLLECTIONS);
  transaction(() => {
    const statements = getStatements();
    const newestUpdate = statements.execute('get_newest_local_collection_update', {}).newestUpdate ?? 0;
    const now = Math.max(Date.now(), newestUpdate + 1);
    storedCollections.forEach((collection) => statements.execute('upsert_local_collection', { ...collection, now }));
    statements.execute('delete_local_collections_updated_before', { updated_before: now });
  });
});

const remove = (paths) => {
  const pathKeys = paths.filter(isAbsolutePath).map(toResolvedPathKey);
  if (pathKeys.length === 0) {
    return;
  }
  writeOrLog('remove', () => transaction(() => {
    const statements = getStatements();
    pathKeys.forEach((pathKey) => statements.execute('delete_local_collection', { path_normalized: pathKey }));
  }));
};

const updateName = (collectionPath, name) => {
  if (!isAbsolutePath(collectionPath) || !isUsableName(name)) {
    return;
  }
  writeOrLog('updateName', () => getStatements().execute('update_local_collection_name', {
    path_normalized: toResolvedPathKey(collectionPath),
    name,
    now: Date.now()
  }));
};

module.exports = {
  list,
  replace,
  remove,
  updateName
};
