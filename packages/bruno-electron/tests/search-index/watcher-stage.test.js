const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

jest.mock('../../src/utils/mount', () => ({
  ...jest.requireActual('../../src/utils/mount'),
  hashFile: jest.fn(() => 'hash-1')
}));

const mockIngestBatch = jest.fn();
jest.mock('../../src/services/search-index/ingest', () => ({
  ingestBatch: (...args) => mockIngestBatch(...args)
}));

const { stageParsedToSearchIndex, removeFromSearchIndexPath, flushSearchIndexStage } = require('../../src/services/search-index/watcher-stage');

describe('watcher-stage search index', () => {
  let collectionPath;
  let requestPath;
  let otherPath;

  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    collectionPath = fs.mkdtempSync(path.join(os.tmpdir(), 'bruno-watcher-'));
    requestPath = path.join(collectionPath, 'req.bru');
    otherPath = path.join(collectionPath, 'other.bru');
    fs.writeFileSync(requestPath, 'meta { name: Test }');
    jest.spyOn(fs, 'statSync').mockReturnValue({ mtimeNs: 100n });
  });

  afterEach(() => {
    jest.useRealTimers();
    fs.statSync.mockRestore?.();
    fs.rmSync(collectionPath, { recursive: true, force: true });
  });

  it('returns the version it read and ingests the watcher data in one batch', () => {
    const version = stageParsedToSearchIndex(collectionPath, requestPath, {
      name: 'Test',
      type: 'http-request',
      request: { method: 'GET', url: 'https://example.com' }
    });
    stageParsedToSearchIndex(collectionPath, otherPath, { name: 'Other', type: 'http-request' });
    expect(version).toEqual({ mtime: 100n, hash: 'hash-1' });
    expect(mockIngestBatch).not.toHaveBeenCalled();

    jest.runOnlyPendingTimers();

    expect(mockIngestBatch).toHaveBeenCalledTimes(1);
    const { parsed } = mockIngestBatch.mock.calls[0][0];
    expect(parsed).toEqual([
      { collectionPath, result: expect.objectContaining({ relativePath: 'req.bru', mtime: 100n, hash: 'hash-1' }) },
      { collectionPath, result: expect.objectContaining({ relativePath: 'other.bru' }) }
    ]);
  });

  it('commits buffered writes immediately when a search read flushes the stage', () => {
    stageParsedToSearchIndex(collectionPath, requestPath, { name: 'Test', type: 'http-request' });

    flushSearchIndexStage();
    expect(mockIngestBatch).toHaveBeenCalledTimes(1);

    jest.runOnlyPendingTimers();
    flushSearchIndexStage();
    expect(mockIngestBatch).toHaveBeenCalledTimes(1);
  });

  it('stages a file that failed to parse with its error', () => {
    const error = new Error('bad yaml');
    stageParsedToSearchIndex(collectionPath, requestPath, { name: 'req.bru', type: 'http-request' }, error);
    jest.runOnlyPendingTimers();

    expect(mockIngestBatch.mock.calls[0][0].parsed[0].result).toEqual(expect.objectContaining({ relativePath: 'req.bru', error }));
  });

  it('keeps only the latest staged result per file', () => {
    stageParsedToSearchIndex(collectionPath, requestPath, { name: 'Old', type: 'http-request' });
    stageParsedToSearchIndex(collectionPath, requestPath, { name: 'New', type: 'http-request' });
    jest.runOnlyPendingTimers();

    const { parsed } = mockIngestBatch.mock.calls[0][0];
    expect(parsed.map((entry) => entry.result.data.name)).toEqual(['New']);
  });

  it('removes search_index rows on unlink, dropping the file\'s earlier staged result', () => {
    stageParsedToSearchIndex(collectionPath, requestPath, { name: 'Test', type: 'http-request' });
    removeFromSearchIndexPath(collectionPath, requestPath);
    jest.runOnlyPendingTimers();

    expect(mockIngestBatch).toHaveBeenCalledWith({ parsed: [], removed: [{ collectionPath, relativePath: 'req.bru' }] });
  });

  it('lets a re-add after an unlink win', () => {
    removeFromSearchIndexPath(collectionPath, requestPath);
    stageParsedToSearchIndex(collectionPath, requestPath, { name: 'Back', type: 'http-request' });
    jest.runOnlyPendingTimers();

    const { parsed, removed } = mockIngestBatch.mock.calls[0][0];
    expect(removed).toEqual([]);
    expect(parsed[0].result.data.name).toBe('Back');
  });
});
