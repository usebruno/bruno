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

const { getBrunoConfig } = require('../store/bruno-config');
const dotEnvWatcher = require('./dotenv-watcher');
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

  it('scans the collection again on a rebuild, even when it was opened from the cache (ignoreInitial)', () => {
    const watchPath = path.join('tmp', 'collection');
    const win = { webContents: { send: jest.fn() } };
    const chokidar = require('chokidar');

    collectionWatcher.addWatcher(win, watchPath, 'collection-uid', {}, null, false, { ignoreInitial: true });
    expect(chokidar.watch.mock.calls[0][1].ignoreInitial).toBe(true);

    watcherHandlers.error({ code: 'UNKNOWN' });

    // files changed while no watcher was running must not stay stale
    expect(chokidar.watch.mock.calls[1][1]).toMatchObject({ usePolling: true, ignoreInitial: false });
  });

  it('falls back to polling for the temp directory watcher too, replaying its files', () => {
    const tempDirectoryPath = path.join('tmp', 'bruno-transient');
    const win = { webContents: { send: jest.fn() } };
    const chokidar = require('chokidar');

    collectionWatcher.addTempDirectoryWatcher(win, tempDirectoryPath, 'collection-uid', path.join('tmp', 'collection'));
    expect(chokidar.watch.mock.calls[0][1]).toMatchObject({ usePolling: false, ignoreInitial: true });

    watcherHandlers.error({ code: 'ENOSPC' });

    expect(mockWatcher.close).toHaveBeenCalled();
    expect(chokidar.watch).toHaveBeenCalledTimes(2);
    expect(chokidar.watch.mock.calls[1][0]).toBe(tempDirectoryPath);
    expect(chokidar.watch.mock.calls[1][1]).toMatchObject({
      usePolling: true,
      interval: POLLING_MODE.LOCAL.intervalMs,
      ignoreInitial: false
    });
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

  it('hands the .env watcher the same polling decision', () => {
    const watchPath = path.join('tmp', 'collection');
    const collectionUid = 'collection-uid';
    const win = { webContents: { send: jest.fn() } };

    collectionWatcher.addWatcher(win, watchPath, collectionUid);
    expect(dotEnvWatcher.addCollectionWatcher).toHaveBeenLastCalledWith(win, watchPath, collectionUid, null);

    watcherHandlers.error({ code: 'UNKNOWN' });

    expect(dotEnvWatcher.addCollectionWatcher).toHaveBeenLastCalledWith(win, watchPath, collectionUid, POLLING_MODE.REMOTE);
  });
});
