const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const mockHost = {
  postMessage: jest.fn(),
  on: jest.fn(),
  kill: jest.fn()
};

jest.mock('electron', () => ({
  utilityProcess: {
    fork: jest.fn(() => mockHost)
  }
}));

const mockSearchIndex = {
  entriesForPaths: jest.fn(() => new Map()),
  countRequestsInCollection: jest.fn(() => 0),
  rowsForPaths: jest.fn(() => []),
  foldersForPaths: jest.fn(() => []),
  transaction: (fn) => fn()
};

const mockJobs = [];
const mockPool = {
  run: jest.fn((type, args, options) => {
    let resolve;
    let reject;
    const promise = new Promise((res, rej) => {
      resolve = res;
      reject = rej;
    });
    mockJobs.push({ args, options, promise, resolve, reject });
    return promise;
  }),
  cancelQueued: jest.fn(() => 0),
  prioritize: jest.fn(() => 1)
};

jest.mock('../pool', () => ({
  getPool: () => mockPool,
  JobType: { ParseFile: 'parse-file' },
  JobPriority: { search: 1, index: 3, mount: 5 }
}));

jest.mock('../search-index', () => ({
  getSearchIndex: () => mockSearchIndex
}));

const mockIngest = jest.fn();
const mockTouch = jest.fn();
let mockWrites = 0;
jest.mock('../search-index/ingest', () => ({
  ingestBatch: ({ parsed = [], touched = [] }) => {
    mockWrites += 1;
    parsed.forEach((entry) => mockIngest(entry));
    touched.forEach((entry) => mockTouch(entry));
  },
  getIndexWriteCount: () => mockWrites
}));

jest.mock('../../cache/requestUids', () => ({
  getRequestUid: (pathname) => pathname
}));

const { SearchService } = require('./index');

// backfill does real fs I/O before queueing jobs, so wait on effects instead of a fixed number of ticks
const waitFor = async (assertion, { timeout = 2000 } = {}) => {
  const start = Date.now();
  for (;;) {
    try {
      return assertion();
    } catch (err) {
      if (Date.now() - start > timeout) throw err;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  }
};

const hostMessage = (message) => {
  const [, listener] = mockHost.on.mock.calls.filter(([event]) => event === 'message').pop();
  listener(message);
};

const lastStatus = (onMessage) => onMessage.mock.calls.map(([message]) => message).filter((message) => message.type === 'status').pop();

describe('SearchService', () => {
  let collectionPath;

  beforeEach(() => {
    jest.clearAllMocks();
    mockJobs.length = 0;
    mockSearchIndex.entriesForPaths.mockReturnValue(new Map());
    mockSearchIndex.countRequestsInCollection.mockReturnValue(0);
    mockSearchIndex.rowsForPaths.mockReturnValue([]);
    mockSearchIndex.foldersForPaths.mockReturnValue([]);
    collectionPath = fs.mkdtempSync(path.join(os.tmpdir(), 'bruno-search-'));
    fs.writeFileSync(path.join(collectionPath, 'hit.bru'), 'meta { name: Hit }');
    fs.writeFileSync(path.join(collectionPath, 'other.bru'), 'meta { name: Other }');
  });

  afterEach(() => {
    fs.rmSync(collectionPath, { recursive: true, force: true });
  });

  it('reports indexing while ripgrep runs for the active search', () => {
    const onMessage = jest.fn();
    const service = new SearchService();
    const id = service.search({ roots: ['/indexed', '/cold'], query: 'hit' }, onMessage);

    expect(lastStatus(onMessage)).toEqual({ type: 'status', id, indexing: true, matchCount: 0 });
    expect(mockHost.postMessage).toHaveBeenCalledWith({ type: 'search', id, roots: ['/indexed', '/cold'], query: 'hit' });

    hostMessage({ type: 'done', id });
    expect(lastStatus(onMessage)).toEqual({ type: 'status', id, indexing: false, matchCount: 0 });
  });

  it('passes each collection\'s ignore config to ripgrep', () => {
    const service = new SearchService();
    const ignore = { '/c': ['generated'] };
    const id = service.search({ roots: ['/c'], query: 'hit', ignore }, jest.fn());

    expect(mockHost.postMessage).toHaveBeenCalledWith({ type: 'search', id, roots: ['/c'], query: 'hit', ignore });
  });

  it('ignores ripgrep messages from a superseded search', () => {
    const onMessage = jest.fn();
    const service = new SearchService();
    const first = service.search({ roots: ['/c'], query: 'a' }, onMessage);
    const second = service.search({ roots: ['/c'], query: 'ab' }, onMessage);
    onMessage.mockClear();

    hostMessage({ type: 'done', id: first });
    hostMessage({ type: 'batch', id: first, root: '/c', paths: ['a.bru'] });

    expect(onMessage).not.toHaveBeenCalled();
    expect(mockPool.run).not.toHaveBeenCalled();
    expect(second).toBe(first + 1);
  });

  it('backfills unindexed candidates at index priority and converges the match count', async () => {
    const hitStat = fs.statSync(path.join(collectionPath, 'hit.bru'), { bigint: true });
    mockSearchIndex.entriesForPaths.mockReturnValue(new Map([['hit.bru', { mtime: hitStat.mtimeNs, hash: 'h' }]]));
    const onMessage = jest.fn();
    const service = new SearchService();
    const id = service.search({ roots: [collectionPath], query: 'hit' }, onMessage);

    hostMessage({ type: 'batch', id, root: collectionPath, paths: ['hit.bru', 'other.bru'] });
    hostMessage({ type: 'done', id });
    expect(onMessage).toHaveBeenCalledWith({ type: 'batch', id, root: collectionPath, paths: ['hit.bru', 'other.bru'] });
    await waitFor(() => expect(mockPool.run).toHaveBeenCalledTimes(1));
    expect(mockJobs[0].args).toEqual(expect.objectContaining({ collectionPath, relativePath: 'other.bru', type: 'request' }));
    expect(mockJobs[0].options).toEqual({ priority: 3 });
    expect(lastStatus(onMessage)).toEqual(expect.objectContaining({ id, indexing: true }));

    mockSearchIndex.countRequestsInCollection.mockReturnValue(2);
    mockJobs[0].resolve({ relativePath: 'other.bru', mtime: 1n, hash: 'x', data: { name: 'Other hit' } });
    await waitFor(() => expect(mockIngest).toHaveBeenCalledWith(expect.objectContaining({
      collectionPath,
      result: expect.objectContaining({ relativePath: 'other.bru' })
    })));
    await waitFor(() => expect(lastStatus(onMessage)).toEqual({ type: 'status', id, indexing: false, matchCount: 2 }));
  });

  it('cancels only the previous search queued jobs when the query changes', async () => {
    const service = new SearchService();
    const id = service.search({ roots: [collectionPath], query: 'a' }, jest.fn());
    hostMessage({ type: 'batch', id, root: collectionPath, paths: ['hit.bru'] });
    await waitFor(() => expect(mockJobs).toHaveLength(1));

    service.search({ roots: [collectionPath], query: 'ab' }, jest.fn());
    expect(mockPool.cancelQueued).toHaveBeenCalledWith([mockJobs[0].promise]);

    mockJobs[0].resolve({ relativePath: 'hit.bru', mtime: 1n, hash: 'x', data: { name: 'Hit' } });
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(mockIngest).toHaveBeenCalledWith(expect.objectContaining({ result: expect.objectContaining({ relativePath: 'hit.bru' }) }));
  });

  it('promotes a queued backfill job to search priority instead of parsing it twice', async () => {
    const service = new SearchService();
    const id = service.search({ roots: [collectionPath], query: 'hit' }, jest.fn());
    hostMessage({ type: 'batch', id, root: collectionPath, paths: ['hit.bru'] });
    await waitFor(() => expect(mockJobs).toHaveLength(1));

    const windowPromise = service.resolveWindow({ id, collectionPath, relativePaths: ['hit.bru'] });
    await waitFor(() => expect(mockPool.prioritize).toHaveBeenCalledWith([mockJobs[0].promise], 1));
    expect(mockPool.run).toHaveBeenCalledTimes(1);

    mockJobs[0].resolve({ relativePath: 'hit.bru', mtime: 1n, hash: 'x', data: { name: 'Hit', type: 'http-request' } });
    const result = await windowPromise;
    expect(result.items).toEqual(expect.arrayContaining([expect.objectContaining({ name: 'Hit' })]));
  });

  it('rejects a window for a collection that is not part of the active search', async () => {
    const service = new SearchService();
    const id = service.search({ roots: [collectionPath], query: 'a' }, jest.fn());
    await expect(service.resolveWindow({ id, collectionPath: path.join(collectionPath, '..', 'elsewhere'), relativePaths: ['hit.bru'] }))
      .rejects.toThrow('not part of the active search');
  });

  it('returns stale for a window whose search was superseded', async () => {
    const service = new SearchService();
    const id = service.search({ roots: [collectionPath], query: 'a' }, jest.fn());
    const windowPromise = service.resolveWindow({ id, collectionPath, relativePaths: ['hit.bru'] });
    await waitFor(() => expect(mockJobs).toHaveLength(1));
    service.search({ roots: [collectionPath], query: 'b' }, jest.fn());
    mockJobs[0].reject(new Error('cancelled'));

    await expect(windowPromise).resolves.toEqual({ stale: true });
    await expect(service.resolveWindow({ id, collectionPath, relativePaths: [] })).resolves.toEqual({ stale: true });
  });

  it('cancel stops ripgrep and cancels queued jobs', async () => {
    const service = new SearchService();
    service.search({ roots: [collectionPath], query: 'a' }, jest.fn());
    service.resolveWindow({ id: 1, collectionPath, relativePaths: ['hit.bru'] });
    await waitFor(() => expect(mockJobs).toHaveLength(1));
    service.cancel();

    expect(mockPool.cancelQueued).toHaveBeenCalledWith([mockJobs[0].promise]);
    expect(mockHost.postMessage).toHaveBeenCalledWith({ type: 'cancel' });
  });

  it('hydrates resolveWindow from search_index rows without parsing indexed paths', async () => {
    const hitStat = fs.statSync(path.join(collectionPath, 'hit.bru'), { bigint: true });
    mockSearchIndex.rowsForPaths.mockReturnValue([{
      requestPath: 'hit.bru',
      requestName: 'Hit',
      requestProtocol: 'http-request',
      requestSeq: 1,
      requestType: 'GET',
      requestUrl: 'https://example.com/hit'
    }]);
    mockSearchIndex.entriesForPaths.mockReturnValue(new Map([['hit.bru', { mtime: hitStat.mtimeNs, hash: 'h' }]]));

    const service = new SearchService();
    const id = service.search({ roots: [collectionPath], query: 'hit' }, () => {});
    const result = await service.resolveWindow({ id, collectionPath, relativePaths: ['hit.bru'] });

    expect(result.stale).toBeFalsy();
    expect(result.items).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: 'Hit', type: 'http-request' })
    ]));
    expect(mockPool.run).not.toHaveBeenCalled();
  });

  it('hydrates an indexed request without a method the same way as a parsed one', async () => {
    const relativePath = 'socket.bru';
    fs.writeFileSync(path.join(collectionPath, relativePath), 'meta { name: Socket }');
    const socketStat = fs.statSync(path.join(collectionPath, relativePath), { bigint: true });
    mockSearchIndex.rowsForPaths.mockReturnValue([{
      requestPath: relativePath,
      requestName: 'Socket',
      requestProtocol: 'ws-request',
      requestSeq: null,
      requestType: null,
      requestUrl: null
    }]);
    mockSearchIndex.entriesForPaths.mockReturnValue(new Map([[relativePath, { mtime: socketStat.mtimeNs, hash: 'h' }]]));

    const service = new SearchService();
    const id = service.search({ roots: [collectionPath], query: 'socket' }, () => {});
    const result = await service.resolveWindow({ id, collectionPath, relativePaths: [relativePath] });

    const [item] = result.items;
    expect(item).toEqual(expect.objectContaining({ name: 'Socket', type: 'ws-request' }));
    expect(item.request.method).toBeUndefined();
    expect(item.request.url).toBeUndefined();
  });

  it('does not serve an index row when the request file is gone', async () => {
    const relativePath = 'gone.bru';
    const absolutePath = path.join(collectionPath, relativePath);
    fs.writeFileSync(absolutePath, 'meta { name: Gone }');
    const indexedStat = fs.statSync(absolutePath, { bigint: true });

    mockSearchIndex.rowsForPaths.mockReturnValue([{
      requestPath: relativePath,
      requestName: 'Gone',
      requestProtocol: 'http-request',
      requestSeq: 1,
      requestType: 'GET',
      requestUrl: 'https://example.com/gone'
    }]);
    mockSearchIndex.entriesForPaths.mockReturnValue(new Map([[relativePath, { mtime: indexedStat.mtimeNs, hash: 'h' }]]));
    fs.unlinkSync(absolutePath);

    const service = new SearchService();
    const id = service.search({ roots: [collectionPath], query: 'gone' }, () => {});
    const windowPromise = service.resolveWindow({ id, collectionPath, relativePaths: [relativePath] });

    await waitFor(() => expect(mockPool.run).toHaveBeenCalledTimes(1));
    mockJobs[0].resolve(null);

    const result = await windowPromise;
    expect(result.items).toEqual([]);
  });

  it('reparses an indexed request whose on-disk content changed before serving the window', async () => {
    const relativePath = 'users.bru';
    const absolutePath = path.join(collectionPath, relativePath);
    fs.writeFileSync(absolutePath, 'meta {\n  name: Get users\n}\nget {\n  url: https://example.com/users\n}\n');
    const indexedStat = fs.statSync(absolutePath, { bigint: true });

    mockSearchIndex.rowsForPaths.mockReturnValue([{
      requestPath: relativePath,
      requestName: 'Get users',
      requestProtocol: 'http-request',
      requestSeq: 1,
      requestType: 'GET',
      requestUrl: 'https://example.com/users'
    }]);
    mockSearchIndex.entriesForPaths.mockReturnValue(new Map([[relativePath, { mtime: indexedStat.mtimeNs, hash: 'old' }]]));

    // simulate an unmounted git pull that renames the request after it was indexed
    await new Promise((resolve) => setTimeout(resolve, 5));
    fs.writeFileSync(absolutePath, 'meta {\n  name: List users\n}\nget {\n  url: https://example.com/users\n}\n');

    const service = new SearchService();
    const id = service.search({ roots: [collectionPath], query: 'list' }, () => {});
    const windowPromise = service.resolveWindow({ id, collectionPath, relativePaths: [relativePath] });

    await waitFor(() => expect(mockPool.run).toHaveBeenCalledTimes(1));
    expect(mockJobs[0].args).toEqual(expect.objectContaining({ collectionPath, relativePath }));
    mockJobs[0].resolve({
      relativePath,
      mtime: fs.statSync(absolutePath, { bigint: true }).mtimeNs,
      hash: 'new',
      data: { name: 'List users', type: 'http-request', request: { method: 'GET', url: 'https://example.com/users' } }
    });

    const result = await windowPromise;
    expect(result.items).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: 'List users', type: 'http-request' })
    ]));
  });

  it('reads only the requested window from the index', async () => {
    const hitStat = fs.statSync(path.join(collectionPath, 'hit.bru'), { bigint: true });
    mockSearchIndex.rowsForPaths.mockReturnValue([{ requestPath: 'hit.bru', requestName: 'Hit', requestProtocol: 'http-request' }]);
    mockSearchIndex.entriesForPaths.mockReturnValue(new Map([['hit.bru', { mtime: hitStat.mtimeNs, hash: 'h' }]]));

    const service = new SearchService();
    const id = service.search({ roots: [collectionPath], query: 'x' }, () => {});
    await service.resolveWindow({ id, collectionPath, relativePaths: ['hit.bru'] });

    expect(mockSearchIndex.rowsForPaths).toHaveBeenCalledWith(collectionPath, ['hit.bru']);
  });

  it('does not recount matches on status ticks when the index has not been written', async () => {
    const onMessage = jest.fn();
    const service = new SearchService();
    const id = service.search({ roots: ['/c'], query: 'x' }, onMessage);
    hostMessage({ type: 'done', id });
    hostMessage({ type: 'done', id });

    await waitFor(() => expect(lastStatus(onMessage)).toEqual(expect.objectContaining({ indexing: false })));
    expect(mockSearchIndex.countRequestsInCollection).toHaveBeenCalledTimes(1);
  });

  it('remembers the new mtime of a touched file whose content is unchanged', async () => {
    const hash = require('node:crypto').createHash('sha256').update(fs.readFileSync(path.join(collectionPath, 'hit.bru'))).digest('hex');
    mockSearchIndex.entriesForPaths.mockReturnValue(new Map([['hit.bru', { mtime: 1n, hash }]]));
    const service = new SearchService();
    const id = service.search({ roots: [collectionPath], query: 'hit' }, jest.fn());

    hostMessage({ type: 'batch', id, root: collectionPath, paths: ['hit.bru'] });
    await waitFor(() => expect(mockTouch).toHaveBeenCalledWith(expect.objectContaining({ collectionPath, relativePath: 'hit.bru', hash })));
    expect(mockPool.run).not.toHaveBeenCalled();
  });
});
