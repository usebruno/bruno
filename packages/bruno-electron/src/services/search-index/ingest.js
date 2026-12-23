const { defaultClassify } = require('../../utils/mount');
const { transaction } = require('../sqlite');
const { getSearchIndex } = require('./index');
const { toRow, toMetaRow } = require('./rows');

const ingestParsedFile = ({ searchIndex, collectionPath, result }) => {
  if (!result?.relativePath) return false;

  const type = defaultClassify(result.relativePath)?.type;
  if (type === 'request') {
    if (result.mtime === undefined) return false;
    return searchIndex.upsert(toRow(collectionPath, result));
  }

  if (result.error) return false;
  const metaRow = toMetaRow(collectionPath, result);
  if (!metaRow) return false;
  return searchIndex.upsertMeta(metaRow);
};

const removeFromSearchIndex = ({ searchIndex, collectionPath, relativePath }) => {
  if (!relativePath) return false;
  return searchIndex.remove(collectionPath, relativePath) || searchIndex.removeMeta(collectionPath, relativePath);
};

// One transaction per batch: a commit per file is the dominant cost when ingesting a collection.
// A file that can't be written is skipped, so it doesn't undo the rest of its batch
const ingestBatch = ({ parsed = [], removed = [] }) => {
  const failures = [];
  const attempt = (relativePath, write) => {
    try {
      write();
    } catch (err) {
      failures.push({ relativePath, err });
    }
  };
  try {
    const searchIndex = getSearchIndex();
    transaction(() => {
      for (const { collectionPath, result } of parsed) {
        attempt(result?.relativePath, () => ingestParsedFile({ searchIndex, collectionPath, result }));
      }
      for (const { collectionPath, relativePath } of removed) {
        attempt(relativePath, () => removeFromSearchIndex({ searchIndex, collectionPath, relativePath }));
      }
    });
    if (failures.length) {
      const [{ relativePath, err }] = failures;
      console.warn(`[search-index] failed to index ${failures.length} file(s), first ${relativePath}`, err);
    }
  } catch (err) {
    console.warn('[search-index] failed to persist search index', err);
  }
};

module.exports = {
  ingestParsedFile,
  ingestBatch,
  removeFromSearchIndex
};
