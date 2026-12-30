const path = require('node:path');
const { getPool, JobType, JobPriority } = require('../pool');

// Parse jobs the legacy (file cache off) mount has handed to the shared worker pool, by file.
const queued = new Map();
// Files the active sidebar search has matched; their parses jump the queue.
const searchHits = new Set();

const keyFor = (collectionPath, relativePath) => `${path.resolve(collectionPath)}\0${relativePath}`;

const parseFile = ({ collectionPath, relativePath, format, type }, { prioritize = false } = {}) => {
  const key = keyFor(collectionPath, relativePath);
  const priority = prioritize || searchHits.has(key) ? JobPriority.search : JobPriority.mount;
  const promise = getPool().run(JobType.ParseFile, { collectionPath, relativePath, format, type }, { priority });
  queued.set(key, promise);
  const forget = () => {
    if (queued.get(key) === promise) queued.delete(key);
  };
  promise.then(forget, forget);
  return promise;
};

// Called with the files ripgrep matched: queued parses for them move ahead of the rest of the mount,
// and parses requested later for the same files start at search priority.
const prioritizeSearchHits = (collectionPath, relativePaths) => {
  const keys = relativePaths.map((relativePath) => keyFor(collectionPath, relativePath));
  keys.forEach((key) => searchHits.add(key));
  const promises = keys.map((key) => queued.get(key)).filter(Boolean);
  if (promises.length) getPool().prioritize(promises, JobPriority.search);
};

const clearSearchHits = () => searchHits.clear();

module.exports = { parseFile, prioritizeSearchHits, clearSearchHits };
