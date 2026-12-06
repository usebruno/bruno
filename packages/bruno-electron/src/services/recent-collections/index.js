const { createHash } = require('node:crypto');
const path = require('node:path');
const { getStatements, transaction } = require('../sqlite');
const { transientManager } = require('../transient');
const { toPathKey } = require('../../utils/path-keys');

const MAX_ROWS = 50;
const MAX_NAME_LENGTH = 256;

const getPathApi = () => (process.platform === 'win32' ? path.win32 : path.posix);

const toName = (value) => (typeof value === 'string' && value.trim() !== '' ? value.slice(0, MAX_NAME_LENGTH) : null);

const toId = (pathKey) => createHash('sha256').update(pathKey).digest('hex');

const toEntry = (value) => {
  const pathApi = getPathApi();
  if (typeof value !== 'string' || !pathApi.isAbsolute(value)) {
    return null;
  }
  const resolvedPath = pathApi.resolve(value);
  const key = toPathKey(resolvedPath);
  const transientKey = toPathKey(pathApi.resolve(transientManager.getRootDirectory()));
  if (key === transientKey || key.startsWith(`${transientKey}${pathApi.sep}`)) {
    return null;
  }
  return { path: resolvedPath, id: toId(key) };
};

const update = (action, change) => {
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

const list = () => getStatements().execute('list_recent_collections', { max_rows: MAX_ROWS });

const record = (collections, lastEvent) => update('record', (statements) => {
  const entries = new Map();
  collections.forEach((collection) => {
    const entry = toEntry(collection.path);
    if (entry && !entries.has(entry.id)) {
      entries.set(entry.id, { ...entry, name: toName(collection.name) });
    }
  });
  const latestUpdatedAt = statements.execute('get_latest_recent_collection_update', {}).updatedAt ?? 0;
  const newestUpdatedAt = Math.max(Date.now(), latestUpdatedAt + 1) + entries.size - 1;
  [...entries.values()].forEach((entry, index) => {
    statements.execute('record_recent_collection', {
      id: entry.id,
      path: entry.path,
      name: entry.name,
      folder_name: getPathApi().basename(entry.path) || entry.path,
      updated_at: newestUpdatedAt - index,
      last_event: lastEvent
    });
  });
  statements.execute('trim_recent_collections', { max_rows: MAX_ROWS });
  return entries.size > 0;
});

const forget = (paths) => update('forget', (statements) => {
  let hasChanged = false;
  paths.forEach((value) => {
    const entry = toEntry(value);
    if (entry && statements.execute('forget_recent_collection', { id: entry.id }).changes > 0) {
      hasChanged = true;
    }
  });
  return hasChanged;
});

const move = (fromPath, toPath) => update('move', (statements) => {
  const from = toEntry(fromPath);
  const to = toEntry(toPath);
  if (!from || !to) {
    return false;
  }
  return statements.execute('move_recent_collection', { from_id: from.id, to_id: to.id, to_path: to.path }).changes > 0;
});

const rename = (collectionPath, name) => update('rename', (statements) => {
  const entry = toEntry(collectionPath);
  const nextName = toName(name);
  if (!entry || !nextName) {
    return false;
  }
  return statements.execute('rename_recent_collection', { id: entry.id, name: nextName }).changes > 0;
});

module.exports = {
  list,
  record,
  forget,
  move,
  rename
};
