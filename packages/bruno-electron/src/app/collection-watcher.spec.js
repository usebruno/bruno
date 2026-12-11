const path = require('path');

const watcherHandlers = {};
const mockWatcher = {
  on: jest.fn((event, handler) => {
    watcherHandlers[event] = handler;
    return mockWatcher;
  }),
  close: jest.fn(),
  add: jest.fn(),
  emit: jest.fn(),
  options: {}
};

jest.mock('chokidar', () => ({
  watch: jest.fn((watchPath, options) => {
    mockWatcher.options = options;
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

const { getBrunoConfig } = require('../store/bruno-config');
const { POLLING_MODE } = require('../utils/watcher');
const collectionWatcher = require('./collection-watcher');

describe('CollectionWatcher', () => {
  beforeEach(() => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    collectionWatcher.closeAllWatchers();
    Object.keys(watcherHandlers).forEach((event) => delete watcherHandlers[event]);
    jest.restoreAllMocks();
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

  it('retries with polling when chokidar throws UNKNOWN error (network share)', () => {
    const watchPath = path.join('tmp', 'collection');
    const collectionUid = 'collection-uid';
    const win = { webContents: { send: jest.fn() } };
    const chokidar = require('chokidar');

    collectionWatcher.addWatcher(win, watchPath, collectionUid);
    expect(chokidar.watch.mock.calls[0][1].usePolling).toBe(false);

    watcherHandlers.error({ code: 'UNKNOWN' });

    expect(mockWatcher.close).toHaveBeenCalled();
    expect(chokidar.watch).toHaveBeenCalledTimes(2);

    const retryOptions = chokidar.watch.mock.calls[1][1];
    expect(retryOptions.usePolling).toBe(true);
    // on a share, the local-disk interval is a stat round-trip per file ten times a second
    expect(retryOptions.interval).toBe(POLLING_MODE.REMOTE.intervalMs);
    expect(retryOptions.binaryInterval).toBe(POLLING_MODE.REMOTE.intervalMs);
  });

  it('retries with fast polling when the local watch limit is hit (ENOSPC)', () => {
    const watchPath = path.join('tmp', 'collection');
    const win = { webContents: { send: jest.fn() } };
    const chokidar = require('chokidar');

    collectionWatcher.addWatcher(win, watchPath, 'collection-uid');

    watcherHandlers.error({ code: 'ENOSPC' });

    const retryOptions = chokidar.watch.mock.calls[1][1];
    expect(retryOptions.usePolling).toBe(true);
    // still a local disk, so edits should keep showing up immediately
    expect(retryOptions.interval).toBe(POLLING_MODE.LOCAL.intervalMs);
  });

  it('keeps the caller\'s options on a rebuild (no rescan that could wipe drafts)', () => {
    const watchPath = path.join('tmp', 'collection');
    const win = { webContents: { send: jest.fn() } };
    const chokidar = require('chokidar');

    collectionWatcher.addWatcher(win, watchPath, 'collection-uid', {}, null, false, { ignoreInitial: true });

    watcherHandlers.error({ code: 'UNKNOWN' });

    expect(chokidar.watch.mock.calls[1][1]).toMatchObject({ usePolling: true, ignoreInitial: true });
  });

  it('retries a local watch-limit error exactly as before (100 ms, no custom binary interval)', () => {
    const watchPath = path.join('tmp', 'collection');
    const win = { webContents: { send: jest.fn() } };
    const chokidar = require('chokidar');

    collectionWatcher.addWatcher(win, watchPath, 'collection-uid');

    watcherHandlers.error({ code: 'EMFILE' });

    const retryOptions = chokidar.watch.mock.calls[1][1];
    expect(retryOptions).toMatchObject({ usePolling: true, interval: 100 });
    expect(retryOptions).not.toHaveProperty('binaryInterval');
  });

  it('does not restart again once the polling watcher is the one erroring', () => {
    const watchPath = path.join('tmp', 'collection');
    const win = { webContents: { send: jest.fn() } };
    const chokidar = require('chokidar');

    collectionWatcher.addWatcher(win, watchPath, 'collection-uid');

    watcherHandlers.error({ code: 'UNKNOWN' });
    watcherHandlers.error({ code: 'UNKNOWN' });

    expect(chokidar.watch).toHaveBeenCalledTimes(2);
  });
  describe('notifyPathAdded (paths Bruno creates itself)', () => {
    const fs = require('fs');
    const os = require('os');
    let collectionDir;
    const win = { webContents: { send: jest.fn() } };

    beforeEach(() => {
      collectionDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bruno-notify-'));
      fs.mkdirSync(path.join(collectionDir, 'folder'));
      fs.writeFileSync(path.join(collectionDir, 'folder', 'new-request.yml'), 'info:\n  name: new\n');
    });

    afterEach(() => {
      fs.rmSync(collectionDir, { recursive: true, force: true });
    });

    it('hands a new file to a watcher that fell back to remote polling (network drive), which reports it', () => {
      collectionWatcher.addWatcher(win, collectionDir, 'collection-uid', {}, POLLING_MODE.REMOTE);
      const requestPath = path.join(collectionDir, 'folder', 'new-request.yml');

      collectionWatcher.notifyPathAdded(requestPath);

      expect(mockWatcher.add).toHaveBeenCalledWith(requestPath);
      // ignoreInitial is off on a normal open, so chokidar reports the added path itself
      expect(mockWatcher.emit).not.toHaveBeenCalled();
    });

    it('reports the path itself when the watcher skips initial files (collection opened from the cache)', () => {
      collectionWatcher.addWatcher(win, collectionDir, 'collection-uid', {}, POLLING_MODE.REMOTE, false, { ignoreInitial: true });
      const folderPath = path.join(collectionDir, 'folder');
      const requestPath = path.join(folderPath, 'new-request.yml');

      collectionWatcher.notifyPathAdded(requestPath);
      collectionWatcher.notifyPathAdded(folderPath);

      expect(mockWatcher.add).toHaveBeenCalledWith(requestPath);
      expect(mockWatcher.emit).toHaveBeenCalledWith('add', requestPath, expect.anything());
      expect(mockWatcher.emit).toHaveBeenCalledWith('addDir', folderPath, expect.anything());
    });

    it.each([
      ['native watching (local disk)', null],
      ['a local disk that ran out of watch handles', POLLING_MODE.LOCAL]
    ])('leaves %s alone', (_label, pollingMode) => {
      collectionWatcher.addWatcher(win, collectionDir, 'collection-uid', {}, pollingMode);

      collectionWatcher.notifyPathAdded(path.join(collectionDir, 'folder', 'new-request.yml'));

      expect(mockWatcher.add).not.toHaveBeenCalled();
      expect(mockWatcher.emit).not.toHaveBeenCalled();
    });

    it('leaves WSL paths alone: they poll by design, not because native watching failed', () => {
      const { isWSLPath } = require('../utils/filesystem');
      isWSLPath.mockReturnValue(true);
      try {
        collectionWatcher.addWatcher(win, collectionDir, 'collection-uid');

        collectionWatcher.notifyPathAdded(path.join(collectionDir, 'folder', 'new-request.yml'));

        expect(mockWatcher.options.usePolling).toBe(true);
        expect(mockWatcher.add).not.toHaveBeenCalled();
      } finally {
        isWSLPath.mockReturnValue(false);
      }
    });

    it('does nothing for a path outside every collection, or one that is not on disk', () => {
      collectionWatcher.addWatcher(win, collectionDir, 'collection-uid', {}, POLLING_MODE.REMOTE);

      collectionWatcher.notifyPathAdded(path.join(os.tmpdir(), 'somewhere-else', 'request.yml'));
      collectionWatcher.notifyPathAdded(path.join(collectionDir, 'folder', 'missing.yml'));

      expect(mockWatcher.add).not.toHaveBeenCalled();
      expect(mockWatcher.emit).not.toHaveBeenCalled();
    });
  });
});
