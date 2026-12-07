const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

jest.mock('../../src/utils/mount', () => ({
  ...jest.requireActual('../../src/utils/mount'),
  hashFileAsync: jest.fn(async () => 'hash-1')
}));

const mockIngestBatch = jest.fn();
jest.mock('../../src/services/search-index/ingest', () => ({
  ingestBatch: (...args) => mockIngestBatch(...args)
}));

const { stageParsedToSearchIndex, removeFromSearchIndexPath } = require('../../src/services/search-index/watcher-stage');

describe('watcher-stage search index', () => {
  let collectionPath;
  let requestPath;

  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    collectionPath = fs.mkdtempSync(path.join(os.tmpdir(), 'bruno-watcher-'));
    requestPath = path.join(collectionPath, 'req.bru');
    fs.writeFileSync(requestPath, 'meta { name: Test }');
    jest.spyOn(fs.promises, 'stat').mockResolvedValue({ mtimeNs: 100n });
  });

  afterEach(() => {
    jest.useRealTimers();
    fs.promises.stat.mockRestore?.();
    fs.rmSync(collectionPath, { recursive: true, force: true });
  });

  it('buffers watcher data and ingests it in one batch', async () => {
    const otherPath = path.join(collectionPath, 'other.bru');
    stageParsedToSearchIndex(collectionPath, requestPath, { name: 'Test', type: 'http-request' });
    stageParsedToSearchIndex(collectionPath, otherPath, { name: 'Other', type: 'http-request' });
    expect(mockIngestBatch).not.toHaveBeenCalled();

    await jest.advanceTimersByTimeAsync(100);

    expect(mockIngestBatch).toHaveBeenCalledTimes(1);
    const { parsed } = mockIngestBatch.mock.calls[0][0];
    expect(parsed).toHaveLength(2);
    expect(parsed[0]).toEqual({
      collectionPath,
      result: expect.objectContaining({ relativePath: 'req.bru', mtime: 100n, hash: 'hash-1' })
    });
  });

  it('reuses a supplied version without stating or hashing the file', async () => {
    stageParsedToSearchIndex(
      collectionPath,
      requestPath,
      { name: 'Test', type: 'http-request' },
      undefined,
      { mtime: 55n, hash: 'precomputed' }
    );
    await jest.advanceTimersByTimeAsync(100);

    expect(fs.promises.stat).not.toHaveBeenCalled();
    expect(mockIngestBatch.mock.calls[0][0].parsed[0].result).toEqual(
      expect.objectContaining({ mtime: 55n, hash: 'precomputed' })
    );
  });

  it('keeps only the latest staged result per file', async () => {
    stageParsedToSearchIndex(collectionPath, requestPath, { name: 'Old', type: 'http-request' });
    stageParsedToSearchIndex(collectionPath, requestPath, { name: 'New', type: 'http-request' });
    await jest.advanceTimersByTimeAsync(100);

    const { parsed } = mockIngestBatch.mock.calls[0][0];
    expect(parsed).toHaveLength(1);
    expect(parsed[0].result.data.name).toBe('New');
  });

  it('stages a file that failed to parse with its error', async () => {
    const error = new Error('bad yaml');
    stageParsedToSearchIndex(collectionPath, requestPath, { name: 'req.bru', type: 'http-request' }, error);
    await jest.advanceTimersByTimeAsync(100);

    expect(mockIngestBatch.mock.calls[0][0].parsed[0].result).toEqual(expect.objectContaining({ relativePath: 'req.bru', error }));
  });

  it('buffers unlinks into the same batch and drops the file\'s earlier ingest', async () => {
    const otherPath = path.join(collectionPath, 'other.bru');
    stageParsedToSearchIndex(collectionPath, requestPath, { name: 'Test', type: 'http-request' });
    stageParsedToSearchIndex(collectionPath, otherPath, { name: 'Other', type: 'http-request' });
    removeFromSearchIndexPath(collectionPath, requestPath);
    await jest.advanceTimersByTimeAsync(100);

    expect(mockIngestBatch).toHaveBeenCalledTimes(1);
    const { parsed, removed } = mockIngestBatch.mock.calls[0][0];
    expect(removed).toEqual([{ collectionPath, relativePath: 'req.bru' }]);
    expect(parsed.map((entry) => entry.result.relativePath)).toEqual(['other.bru']);
  });

  it('lets a re-add after an unlink win', async () => {
    removeFromSearchIndexPath(collectionPath, requestPath);
    stageParsedToSearchIndex(collectionPath, requestPath, { name: 'Back', type: 'http-request' });
    await jest.advanceTimersByTimeAsync(100);

    const { parsed, removed } = mockIngestBatch.mock.calls[0][0];
    expect(removed).toEqual([]);
    expect(parsed[0].result.data.name).toBe('Back');
  });
});
