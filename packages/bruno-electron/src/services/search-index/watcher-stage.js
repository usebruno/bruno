const fs = require('node:fs');
const { defaultClassify, hashFile, relativePathWithin } = require('../../utils/mount');
const { getSearchIndex } = require('./index');
const { ingestParsedFile, ingestBatch, removeFromSearchIndex } = require('./ingest');

const INDEXED_TYPES = new Set(['request', 'folder', 'collection', 'config']);

// While a collection loads, its files are written to the index a batch at a time, in one transaction each:
// a commit per file was most of the time the watcher spent loading a large collection
const BATCH_SIZE = 500;
const BATCH_FLUSH_MS = 250;
const batchingCollections = new Set();
let pendingWrites = [];
let flushTimer = null;

const flushSearchIndexWrites = () => {
  clearTimeout(flushTimer);
  flushTimer = null;
  if (!pendingWrites.length) return;
  const parsed = pendingWrites;
  pendingWrites = [];
  ingestBatch({ parsed });
};

const startSearchIndexBatch = (collectionPath) => {
  batchingCollections.add(collectionPath);
};

const endSearchIndexBatch = (collectionPath) => {
  batchingCollections.delete(collectionPath);
  flushSearchIndexWrites();
};

// A file that failed to parse is staged with its error so the index stops matching its previous name/url.
// Returns the { mtime, hash } it read so the file cache can stage the same version without re-hashing
const stageParsedToSearchIndex = (collectionPath, pathname, data, error) => {
  const relativePath = relativePathWithin(collectionPath, pathname);
  if (!relativePath || !INDEXED_TYPES.has(defaultClassify(relativePath)?.type)) return null;
  try {
    const version = { mtime: fs.statSync(pathname, { bigint: true }).mtimeNs, hash: hashFile(pathname) };
    const result = { relativePath, ...version, data, error };
    if (batchingCollections.has(collectionPath)) {
      pendingWrites.push({ collectionPath, result });
      if (pendingWrites.length >= BATCH_SIZE) flushSearchIndexWrites();
      else flushTimer ??= setTimeout(flushSearchIndexWrites, BATCH_FLUSH_MS);
      return version;
    }
    ingestParsedFile({ searchIndex: getSearchIndex(), collectionPath, result });
    return version;
  } catch (err) {
    console.warn('[search-index] watcher ingest failed', pathname, err);
    return null;
  }
};

const removeFromSearchIndexPath = (collectionPath, pathname) => {
  const relativePath = relativePathWithin(collectionPath, pathname);
  if (!relativePath) return;
  // a held write for the file must not land after its removal
  flushSearchIndexWrites();
  try {
    removeFromSearchIndex({ searchIndex: getSearchIndex(), collectionPath, relativePath });
  } catch (err) {
    console.warn('[search-index] watcher remove failed', pathname, err);
  }
};

module.exports = { stageParsedToSearchIndex, removeFromSearchIndexPath, startSearchIndexBatch, endSearchIndexBatch };
