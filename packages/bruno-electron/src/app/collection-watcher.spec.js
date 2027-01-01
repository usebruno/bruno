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

jest.mock('../ipc/mount', () => ({
  isMounted: jest.fn(() => false)
}));

const { getBrunoConfig } = require('../store/bruno-config');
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

  it('retries with polling when chokidar throws UNKNOWN error (network share)', () => {
    const watchPath = path.join('tmp', 'collection');
    const collectionUid = 'collection-uid';
    const win = { webContents: { send: jest.fn() } };

    collectionWatcher.addWatcher(win, watchPath, collectionUid);

    // Simulate chokidar emitting an UNKNOWN error (e.g. network drive / SMB share)
    watcherHandlers.error({ code: 'UNKNOWN' });

    // Verify watcher was restarted with usePolling: true
    const watchCalls = require('chokidar').watch.mock.calls;
    const lastCall = watchCalls[watchCalls.length - 1];
    expect(lastCall[1].usePolling).toBe(true);
  });
});

describe('CollectionWatcher collection mounted event', () => {
  const { isMounted } = require('../ipc/mount');
  const collectionUid = 'collection-uid';

  const mountedEvents = (win) => win.webContents.send.mock.calls.filter(([channel]) => channel === 'main:collection-mounted');

  afterEach(() => {
    collectionWatcher.cleanupLoadingState(collectionUid);
    isMounted.mockReset();
    isMounted.mockReturnValue(false);
  });

  it('sends the mounted event once discovery finds no files to load', () => {
    const win = { webContents: { send: jest.fn() } };

    collectionWatcher.startCollectionDiscovery(win, collectionUid);
    expect(mountedEvents(win)).toEqual([]);

    collectionWatcher.completeCollectionDiscovery(win, collectionUid);

    expect(mountedEvents(win)).toEqual([['main:collection-mounted', { collectionUid }]]);
  });

  it('sends the mounted event only after the last discovered file is processed', () => {
    const win = { webContents: { send: jest.fn() } };

    collectionWatcher.startCollectionDiscovery(win, collectionUid);
    collectionWatcher.addFileToProcessing(collectionUid, 'a.bru');
    collectionWatcher.addFileToProcessing(collectionUid, 'b.bru');
    collectionWatcher.completeCollectionDiscovery(win, collectionUid);
    collectionWatcher.markFileAsProcessed(win, collectionUid, 'a.bru');
    expect(mountedEvents(win)).toEqual([]);

    collectionWatcher.markFileAsProcessed(win, collectionUid, 'b.bru');

    expect(mountedEvents(win)).toEqual([['main:collection-mounted', { collectionUid }]]);
  });

  it('sends no mounted event for a collection the mount manager mounted', () => {
    isMounted.mockReturnValue(true);
    const win = { webContents: { send: jest.fn() } };

    collectionWatcher.startCollectionDiscovery(win, collectionUid);
    collectionWatcher.completeCollectionDiscovery(win, collectionUid);

    expect(isMounted).toHaveBeenCalledWith(collectionUid);
    expect(mountedEvents(win)).toEqual([]);
  });
});
