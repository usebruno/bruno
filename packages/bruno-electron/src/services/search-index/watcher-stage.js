const fs = require('node:fs');
const { defaultClassify, hashFile, relativePathWithin } = require('../../utils/mount');
const { ingestBatch } = require('./ingest');

const INDEXED_TYPES = new Set(['request', 'folder', 'collection', 'config']);
const FLUSH_DELAY_MS = 100;

// A mount reports every file through the watcher, and a commit per file dominates its cost, so writes are
// buffered and committed in one transaction per flush. One op per file: the latest add or unlink wins.
const pending = new Map();
let flushTimer = null;

// Search reads call this first so a file the watcher just reported is never missing from the index.
const flushSearchIndexStage = () => {
  clearTimeout(flushTimer);
  flushTimer = null;
  if (!pending.size) return;
  const parsed = [];
  const removed = [];
  for (const op of pending.values()) (op.result ? parsed : removed).push(op);
  pending.clear();
  ingestBatch({ parsed, removed });
};

const enqueue = (collectionPath, relativePath, op) => {
  pending.set(`${collectionPath}\0${relativePath}`, op);
  if (flushTimer) return;
  flushTimer = setTimeout(flushSearchIndexStage, FLUSH_DELAY_MS);
  flushTimer.unref?.();
};

// A file that failed to parse is staged with its error so the index stops matching its previous name/url.
// Returns the { mtime, hash } it read so the file cache can stage the same version without re-hashing
const stageParsedToSearchIndex = (collectionPath, pathname, data, error) => {
  const relativePath = relativePathWithin(collectionPath, pathname);
  if (!relativePath || !INDEXED_TYPES.has(defaultClassify(relativePath)?.type)) return null;
  try {
    const version = { mtime: fs.statSync(pathname, { bigint: true }).mtimeNs, hash: hashFile(pathname) };
    enqueue(collectionPath, relativePath, { collectionPath, result: { relativePath, ...version, data, error } });
    return version;
  } catch (err) {
    console.warn('[search-index] watcher ingest failed', pathname, err);
    return null;
  }
};

const removeFromSearchIndexPath = (collectionPath, pathname) => {
  const relativePath = relativePathWithin(collectionPath, pathname);
  if (!relativePath) return;
  enqueue(collectionPath, relativePath, { collectionPath, relativePath });
};

module.exports = { stageParsedToSearchIndex, removeFromSearchIndexPath, flushSearchIndexStage };
