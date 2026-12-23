const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

jest.mock('../../src/utils/mount', () => ({
  ...jest.requireActual('../../src/utils/mount'),
  hashFile: jest.fn(() => 'hash-1')
}));

const mockIngest = jest.fn();
const mockIngestBatch = jest.fn();
const mockRemove = jest.fn();
jest.mock('../../src/services/search-index/ingest', () => ({
  ingestParsedFile: (...args) => mockIngest(...args),
  ingestBatch: (...args) => mockIngestBatch(...args),
  removeFromSearchIndex: (...args) => mockRemove(...args)
}));

const mockSearchIndex = { id: 'index' };
jest.mock('../../src/services/search-index', () => ({
  getSearchIndex: () => mockSearchIndex
}));

const {
  stageParsedToSearchIndex,
  removeFromSearchIndexPath,
  startSearchIndexBatch,
  endSearchIndexBatch
} = require('../../src/services/search-index/watcher-stage');

describe('watcher-stage search index', () => {
  let collectionPath;
  let requestPath;

  beforeEach(() => {
    jest.clearAllMocks();
    collectionPath = fs.mkdtempSync(path.join(os.tmpdir(), 'bruno-watcher-'));
    requestPath = path.join(collectionPath, 'req.bru');
    fs.writeFileSync(requestPath, 'meta { name: Test }');
    jest.spyOn(fs, 'statSync').mockReturnValue({ mtimeNs: 100n });
  });

  afterEach(() => {
    endSearchIndexBatch(collectionPath);
    jest.useRealTimers();
    fs.rmSync(collectionPath, { recursive: true, force: true });
    fs.statSync.mockRestore?.();
  });

  it('ingests parsed watcher data into search_index', () => {
    stageParsedToSearchIndex(collectionPath, requestPath, {
      name: 'Test',
      type: 'http-request',
      request: { method: 'GET', url: 'https://example.com' }
    });

    expect(mockIngest).toHaveBeenCalledWith(expect.objectContaining({
      searchIndex: mockSearchIndex,
      collectionPath,
      result: expect.objectContaining({
        relativePath: 'req.bru',
        mtime: 100n,
        hash: 'hash-1'
      })
    }));
  });

  it('stages a file that failed to parse with its error', () => {
    const error = new Error('bad yaml');
    stageParsedToSearchIndex(collectionPath, requestPath, { name: 'req.bru', type: 'http-request' }, error);

    expect(mockIngest).toHaveBeenCalledWith(expect.objectContaining({
      result: expect.objectContaining({ relativePath: 'req.bru', error })
    }));
  });

  it('removes search_index rows on unlink', () => {
    removeFromSearchIndexPath(collectionPath, requestPath);
    expect(mockRemove).toHaveBeenCalledWith({
      searchIndex: mockSearchIndex,
      collectionPath,
      relativePath: 'req.bru'
    });
  });

  describe('while a collection loads', () => {
    it('holds its writes and ingests them in one batch when loading ends', () => {
      startSearchIndexBatch(collectionPath);
      const version = stageParsedToSearchIndex(collectionPath, requestPath, { name: 'Test' });
      stageParsedToSearchIndex(collectionPath, path.join(collectionPath, 'other.bru'), { name: 'Other' });

      expect(version).toEqual({ mtime: 100n, hash: 'hash-1' });
      expect(mockIngest).not.toHaveBeenCalled();
      expect(mockIngestBatch).not.toHaveBeenCalled();

      endSearchIndexBatch(collectionPath);

      expect(mockIngestBatch).toHaveBeenCalledTimes(1);
      expect(mockIngestBatch.mock.calls[0][0].parsed.map(({ collectionPath: c, result }) => [c, result.relativePath]))
        .toEqual([[collectionPath, 'req.bru'], [collectionPath, 'other.bru']]);
    });

    it('ingests a batch of 500 writes without waiting', () => {
      startSearchIndexBatch(collectionPath);
      for (let i = 0; i < 500; i++) {
        stageParsedToSearchIndex(collectionPath, path.join(collectionPath, `r${i}.bru`), { name: `r${i}` });
      }

      expect(mockIngestBatch).toHaveBeenCalledTimes(1);
      expect(mockIngestBatch.mock.calls[0][0].parsed).toHaveLength(500);
    });

    it('ingests held writes after a short wait', () => {
      jest.useFakeTimers();
      startSearchIndexBatch(collectionPath);
      stageParsedToSearchIndex(collectionPath, requestPath, { name: 'Test' });

      jest.advanceTimersByTime(250);

      expect(mockIngestBatch).toHaveBeenCalledTimes(1);
    });

    it('ingests held writes before a removal', () => {
      const calls = [];
      mockIngestBatch.mockImplementation(() => calls.push('ingest'));
      mockRemove.mockImplementation(() => calls.push('remove'));
      startSearchIndexBatch(collectionPath);

      stageParsedToSearchIndex(collectionPath, requestPath, { name: 'Test' });
      removeFromSearchIndexPath(collectionPath, requestPath);

      expect(calls).toEqual(['ingest', 'remove']);
    });

    it('writes other collections at once', () => {
      const otherCollection = path.join(os.tmpdir(), 'another-collection');
      startSearchIndexBatch(otherCollection);
      stageParsedToSearchIndex(collectionPath, requestPath, { name: 'Test' });

      expect(mockIngest).toHaveBeenCalledTimes(1);
      endSearchIndexBatch(otherCollection);
    });
  });
});
