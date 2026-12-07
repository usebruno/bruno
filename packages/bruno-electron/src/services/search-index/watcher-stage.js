const fs = require('node:fs');
const { defaultClassify, hashFileAsync, relativePathWithin } = require('../../utils/mount');
const { ingestBatch } = require('./ingest');

const INDEXED_TYPES = new Set(['request', 'folder', 'collection', 'config']);

const FLUSH_DELAY_MS = 100;
const HASH_CONCURRENCY = 16;

// Watcher results are buffered and committed in one transaction per flush: during a mount the
// watcher reports every file, and a sync hash + SQLite commit per file would block the main thread.
// One pending op per file (the latest wins), so a remove can never be overtaken by an older add.
const pending = new Map();
let flushTimer = null;
let flushing = false;

const pendingKey = (collectionPath, relativePath) => `${collectionPath}\0${relativePath}`;

const mapPool = async (items, concurrency, mapper) => {
  const results = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(concurrency, Math.max(items.length, 1)) }, async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await mapper(items[index], index);
    }
  });
  await Promise.all(workers);
  return results;
};

const resolveVersion = async (entry) => {
  if (entry.version?.mtime != null && entry.version?.hash) {
    return { mtime: entry.version.mtime, hash: entry.version.hash };
  }
  const [stat, hash] = await Promise.all([
    fs.promises.stat(entry.pathname, { bigint: true }),
    hashFileAsync(entry.pathname)
  ]);
  return { mtime: stat.mtimeNs, hash };
};

const flush = async () => {
  flushTimer = null;
  flushing = true;
  const entries = [...pending.values()];
  pending.clear();
  const parsed = [];
  const removed = [];
  try {
    for (const entry of entries) {
      if (entry.remove) removed.push({ collectionPath: entry.collectionPath, relativePath: entry.relativePath });
    }
    const toIngest = entries.filter((entry) => !entry.remove);
    await mapPool(toIngest, HASH_CONCURRENCY, async (entry) => {
      try {
        const { mtime, hash } = await resolveVersion(entry);
        parsed.push({
          collectionPath: entry.collectionPath,
          result: {
            relativePath: entry.relativePath,
            mtime,
            hash,
            data: entry.data,
            error: entry.error
          }
        });
      } catch (err) {
        console.warn('[search-index] watcher ingest failed', entry.pathname, err);
      }
    });
    if (parsed.length || removed.length) ingestBatch({ parsed, removed });
  } finally {
    flushing = false;
    if (pending.size) scheduleFlush();
  }
};

const scheduleFlush = () => {
  // a running flush reschedules itself when it finishes, keeping flushes (and their writes) in order
  if (flushTimer || flushing) return;
  flushTimer = setTimeout(flush, FLUSH_DELAY_MS);
  flushTimer.unref?.();
};

// A file that failed to parse is staged with its error so the index stops matching its previous name/url.
// Optional `version` ({ mtime, hash, raw? }) skips disk I/O when the caller already hashed the file.
const stageParsedToSearchIndex = (collectionPath, pathname, data, error, version) => {
  const relativePath = relativePathWithin(collectionPath, pathname);
  if (!relativePath || !INDEXED_TYPES.has(defaultClassify(relativePath)?.type)) return;
  pending.set(pendingKey(collectionPath, relativePath), {
    collectionPath,
    relativePath,
    pathname,
    data,
    error,
    version
  });
  scheduleFlush();
};

const removeFromSearchIndexPath = (collectionPath, pathname) => {
  const relativePath = relativePathWithin(collectionPath, pathname);
  if (!relativePath) return;
  pending.set(pendingKey(collectionPath, relativePath), { collectionPath, relativePath, remove: true });
  scheduleFlush();
};

module.exports = { stageParsedToSearchIndex, removeFromSearchIndexPath };
