const path = require('path');

const watcherHandlers = {};
const mockWatcher = {
  on: jest.fn((event, handler) => {
    watcherHandlers[event] = handler;
    return mockWatcher;
  }),
  close: jest.fn()
};

jest.mock('chokidar', () => ({
  watch: jest.fn((watchPath, options) => {
    return mockWatcher;
  })
}));

jest.mock('../utils/filesystem', () => ({
  hasRequestExtension: jest.fn(),
  isWSLPath: jest.fn(() => false),
  normalizeAndResolvePath: jest.fn((pathname) => pathname),
  sizeInMB: jest.fn(),
  getCollectionFormat: jest.fn(() => 'bru')
}));

jest.mock('@usebruno/filestore', () => ({
  parseEnvironment: jest.fn(),
  parseRequest: jest.fn(),
  parseRequestViaWorker: jest.fn(),
  parseCollection: jest.fn(),
  parseFolder: jest.fn()
}), { virtual: true });

jest.mock('@usebruno/common/utils', () => ({
  parseValueByDataType: jest.fn()
}), { virtual: true });

jest.mock('../utils/common', () => ({
  uuid: jest.fn(() => 'uuid')
}));

jest.mock('../cache/requestUids', () => ({
  getRequestUid: jest.fn()
}));

jest.mock('../utils/encryption', () => ({
  decryptStringSafe: jest.fn()
}));

jest.mock('../store/env-secrets', () => jest.fn().mockImplementation(() => ({})));

jest.mock('../services/snapshot', () => ({
  getCollection: jest.fn()
}));

jest.mock('../utils/collection', () => ({
  parseFileMeta: jest.fn(),
  hydrateRequestWithUuid: jest.fn()
}));

jest.mock('../utils/parse', () => ({
  parseLargeRequestWithRedaction: jest.fn()
}));

jest.mock('../utils/transformBrunoConfig', () => ({
  transformBrunoConfigAfterRead: jest.fn()
}));

jest.mock('./dotenv-watcher', () => ({
  addCollectionWatcher: jest.fn(),
  removeCollectionWatcher: jest.fn()
}));

jest.mock('../services/mount/parse-queue', () => ({
  parseFile: jest.fn()
}));

jest.mock('../services/search-index/watcher-stage', () => ({
  stageParsedToSearchIndex: jest.fn(() => null),
  removeFromSearchIndexPath: jest.fn(),
  startSearchIndexBatch: jest.fn(),
  endSearchIndexBatch: jest.fn()
}));

const fs = require('fs');
const os = require('os');
const { getBrunoConfig } = require('../store/bruno-config');
const { hasRequestExtension } = require('../utils/filesystem');
const { parseFileMeta } = require('../utils/collection');
const parseQueue = require('../services/mount/parse-queue');
const { startSearchIndexBatch, endSearchIndexBatch } = require('../services/search-index/watcher-stage');
const collectionWatcher = require('./collection-watcher');

describe('CollectionWatcher', () => {
  afterEach(() => {
    collectionWatcher.closeAllWatchers();
    Object.keys(watcherHandlers).forEach((event) => delete watcherHandlers[event]);
    jest.clearAllMocks();
  });

  it('honors configured ignore paths during the initial scan', () => {
    const watchPath = path.join('tmp', 'collection');
    const collectionUid = 'collection-uid';
    const brunoConfig = { ignore: ['ignored'] };
    const win = { webContents: { send: jest.fn() } };

    collectionWatcher.addWatcher(win, watchPath, collectionUid, brunoConfig);

    expect(getBrunoConfig(collectionUid)).toEqual(brunoConfig);

    const ignored = require('chokidar').watch.mock.calls[0][1].ignored;
    const ignoredDir = path.join(watchPath, 'ignored', 'somefile.yml');
    const visibleDir = path.join(watchPath, 'visible', 'somefile.yml');
    const gitDir = path.join(watchPath, '.git', 'config');
    const nodeModulesDir = path.join(watchPath, 'node_modules', 'package', 'index.js');

    expect(ignored(ignoredDir)).toBe(true);
    expect(ignored(visibleDir)).toBe(false);
    expect(ignored(gitDir)).toBe(true);
    expect(ignored(nodeModulesDir)).toBe(true);
  });

  describe('loading a collection in the background', () => {
    let watchPath;

    beforeEach(() => {
      watchPath = fs.mkdtempSync(path.join(os.tmpdir(), 'bruno-watcher-spec-'));
      fs.writeFileSync(path.join(watchPath, 'req.bru'), 'meta { name: Req }');
      hasRequestExtension.mockReturnValue(true);
      parseFileMeta.mockImplementation(() => ({ name: 'Req', type: 'http-request' }));
      parseQueue.parseFile.mockResolvedValue({ data: { name: 'Req', type: 'http-request', request: { url: 'https://example.com' } } });
    });

    afterEach(() => {
      fs.rmSync(watchPath, { recursive: true, force: true });
    });

    it('sends each update of a file as it was when sent, in one batch', async () => {
      const win = { isDestroyed: () => false, webContents: { send: jest.fn() } };
      collectionWatcher.addWatcher(win, watchPath, 'collection-uid', {}, false, true);

      await watcherHandlers.add(path.join(watchPath, 'req.bru'));
      expect(win.webContents.send).not.toHaveBeenCalledWith('main:collection-tree-updated', expect.anything(), expect.anything());
      watcherHandlers.ready();

      const batches = win.webContents.send.mock.calls.filter(([channel, type]) => channel === 'main:collection-tree-updated' && type === 'addBatch');
      expect(batches).toHaveLength(1);
      expect(batches[0][2].map(({ payload }) => [payload.partial, payload.loading, payload.data.request?.url ?? null])).toEqual([
        [true, false, null],
        [false, true, null],
        [false, false, 'https://example.com']
      ]);
    });

    it('holds search index writes while the collection loads', async () => {
      const win = { isDestroyed: () => false, webContents: { send: jest.fn() } };
      collectionWatcher.addWatcher(win, watchPath, 'collection-uid', {}, false, true);

      expect(startSearchIndexBatch).toHaveBeenCalledWith(watchPath);
      await watcherHandlers.add(path.join(watchPath, 'req.bru'));
      expect(endSearchIndexBatch).not.toHaveBeenCalled();

      watcherHandlers.ready();

      expect(endSearchIndexBatch).toHaveBeenCalledWith(watchPath);
    });
  });
});
