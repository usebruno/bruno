let mockSearchIndex;
jest.mock('../../src/services/search-index', () => ({ getSearchIndex: () => mockSearchIndex }));

// as SQLite does, undoes every write of a transaction that throws
jest.mock('../../src/services/sqlite', () => ({
  transaction: (callback) => {
    const before = mockSearchIndex.snapshot();
    try {
      callback();
    } catch (err) {
      mockSearchIndex.restore(before);
      throw err;
    }
  }
}));

const { ingestParsedFile, ingestBatch, removeFromSearchIndex } = require('../../src/services/search-index/ingest');

const makeSearchIndex = () => {
  let rows = new Map();
  return {
    snapshot: () => new Map(rows),
    restore: (before) => {
      rows = before;
    },
    upsert: (entry) => {
      const prior = rows.get(entry.requestPath);
      if (prior && prior.mtime > entry.mtime) return false;
      if (prior && prior.mtime === entry.mtime && prior.hash === entry.hash) return false;
      rows.set(entry.requestPath, { mtime: entry.mtime, hash: entry.hash, name: entry.requestName });
      return true;
    },
    upsertMeta: () => false,
    remove: (collectionPath, requestPath) => {
      if (!rows.has(requestPath)) return false;
      rows.delete(requestPath);
      return true;
    },
    removeMeta: () => false,
    get: (requestPath) => rows.get(requestPath)
  };
};

describe('search-index ingest', () => {
  it('skips stale bulk writes when a newer row exists', () => {
    const searchIndex = makeSearchIndex();
    const ctx = {
      searchIndex,
      collectionPath: '/tmp/collection',
      collectionName: 'Collection'
    };

    ingestParsedFile({
      ...ctx,
      result: {
        relativePath: 'req.bru',
        mtime: 200n,
        hash: 'new',
        data: { name: 'New', type: 'http-request', request: { method: 'GET', url: '/' } }
      }
    });

    const stale = ingestParsedFile({
      ...ctx,
      result: {
        relativePath: 'req.bru',
        mtime: 100n,
        hash: 'old',
        data: { name: 'Old', type: 'http-request', request: { method: 'GET', url: '/' } }
      }
    });

    expect(stale).toBe(false);
    expect(searchIndex.get('req.bru').name).toBe('New');
  });

  it('does not rewrite unchanged entries', () => {
    const searchIndex = makeSearchIndex();
    const ctx = {
      searchIndex,
      collectionPath: '/tmp/collection',
      collectionName: 'Collection'
    };
    const result = {
      relativePath: 'req.bru',
      mtime: 10n,
      hash: 'h1',
      data: { name: 'One', type: 'http-request', request: { method: 'GET', url: '/' } }
    };
    ingestParsedFile({ ...ctx, result });
    const changed = ingestParsedFile({ ...ctx, result: { ...result } });
    expect(changed).toBe(false);
  });

  it('removes request rows', () => {
    const searchIndex = makeSearchIndex();
    ingestParsedFile({
      searchIndex,
      collectionPath: '/tmp/collection',
      collectionName: 'Collection',
      result: {
        relativePath: 'req.bru',
        mtime: 1n,
        hash: 'h',
        data: { name: 'One', type: 'http-request', request: { method: 'GET', url: '/' } }
      }
    });
    expect(removeFromSearchIndex({ searchIndex, collectionPath: '/tmp/collection', relativePath: 'req.bru' })).toBe(true);
    expect(searchIndex.get('req.bru')).toBeUndefined();
  });

  it('keeps the rest of a batch when one of its files cannot be written', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    mockSearchIndex = makeSearchIndex();
    const { upsert } = mockSearchIndex;
    mockSearchIndex.upsert = (entry) => {
      if (entry.requestPath === 'bad.bru') throw new Error('cannot be bound');
      return upsert(entry);
    };
    const parsed = ['one.bru', 'bad.bru', 'two.bru'].map((relativePath) => ({
      collectionPath: '/tmp/collection',
      result: { relativePath, mtime: 1n, hash: 'h', data: { name: relativePath, type: 'http-request', request: { method: 'GET', url: '/' } } }
    }));

    ingestBatch({ parsed });

    expect(mockSearchIndex.get('one.bru').name).toBe('one.bru');
    expect(mockSearchIndex.get('two.bru').name).toBe('two.bru');
    expect(mockSearchIndex.get('bad.bru')).toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });
});
