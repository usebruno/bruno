const path = require('node:path');
const { EventEmitter } = require('node:events');

jest.mock('electron', () => ({
  ipcMain: { handle: jest.fn() }
}));
jest.mock('../services/transient', () => ({
  transientManager: { getRootDirectory: () => '/app-data/tmp/transient' }
}));
jest.mock('../services/collection-search/find-in-folders', () => ({
  findCollectionsInFolders: jest.fn()
}));
jest.mock('../services/collection-search/importable-files', () => ({
  readImportableFileText: jest.fn()
}));
jest.mock('./collection-scan', () => ({
  readSearchLocationPaths: jest.fn()
}));

const { ipcMain } = require('electron');
const { findCollectionsInFolders } = require('../services/collection-search/find-in-folders');
const { readImportableFileText } = require('../services/collection-search/importable-files');
const { readSearchLocationPaths } = require('./collection-scan');
const { findInFolders, cancelSearch, readImportableFile, registerCollectionSearchIpc } = require('./collection-search');

const pickedFolder = path.resolve('picked');

const waitForAbort = (signal) =>
  new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason);
      return;
    }
    signal.addEventListener('abort', () => reject(signal.reason));
  });

const untilSearchStarts = () => new Promise((resolve) => setImmediate(resolve));

describe('collection search IPC', () => {
  let sender;

  beforeEach(() => {
    jest.clearAllMocks();
    readSearchLocationPaths.mockResolvedValue([]);
    sender = new EventEmitter();
  });

  it('registers the search and cancel channels', () => {
    registerCollectionSearchIpc();

    expect(ipcMain.handle.mock.calls.map(([channel]) => channel)).toEqual([
      'renderer:collection-search:find-in-folders',
      'renderer:collection-search:cancel',
      'renderer:collection-search:read-importable-file'
    ]);
  });

  it('reads an importable file by its absolute path', async () => {
    readImportableFileText.mockResolvedValue('text');

    await expect(readImportableFile({ path: pickedFolder })).resolves.toBe('text');
    expect(readImportableFileText).toHaveBeenCalledWith(pickedFolder);
  });

  it.each([
    ['nothing', undefined],
    ['a relative path', { path: 'openapi.json' }],
    ['a non-string path', { path: 42 }]
  ])('refuses to read %s', (_description, request) => {
    expect(() => readImportableFile(request)).toThrow('Reading an importable file needs an absolute path');
    expect(readImportableFileText).not.toHaveBeenCalled();
  });

  it('searches the picked folders and leaves out the transient folder', async () => {
    const result = { folders: [], collections: [], brokenCollectionPaths: [], unreadableFolderCount: 0, stoppedEarly: false };
    findCollectionsInFolders.mockResolvedValue(result);

    await expect(findInFolders({ requestId: 'search-1', paths: [pickedFolder] }, sender)).resolves.toBe(result);
    expect(findCollectionsInFolders).toHaveBeenCalledWith([pickedFolder], {
      signal: expect.any(AbortSignal),
      excludedFolders: ['/app-data/tmp/transient'],
      searchLocationPaths: []
    });
  });

  it('passes the whole repository option on', async () => {
    findCollectionsInFolders.mockResolvedValue({ folders: [] });

    await findInFolders({ requestId: 'search-6', paths: [pickedFolder], wholeRepository: true }, sender);

    expect(findCollectionsInFolders).toHaveBeenCalledWith([pickedFolder], {
      signal: expect.any(AbortSignal),
      excludedFolders: ['/app-data/tmp/transient'],
      wholeRepository: true,
      searchLocationPaths: []
    });
  });

  it('tells the search which folders My computer searches', async () => {
    const searchLocationPaths = [path.resolve('documents', 'bruno'), path.resolve('projects')];
    readSearchLocationPaths.mockResolvedValue(searchLocationPaths);
    findCollectionsInFolders.mockResolvedValue({ folders: [] });

    await findInFolders({ requestId: 'search-11', paths: [pickedFolder] }, sender);

    expect(findCollectionsInFolders).toHaveBeenCalledWith([pickedFolder], expect.objectContaining({ searchLocationPaths }));
  });

  it('still searches the picked folders when the search locations cannot be read', async () => {
    readSearchLocationPaths.mockRejectedValue(new Error('Failed to get documents path'));
    findCollectionsInFolders.mockResolvedValue({ folders: [] });

    await expect(findInFolders({ requestId: 'search-12', paths: [pickedFolder] }, sender)).resolves.toEqual({ folders: [] });
    expect(findCollectionsInFolders).toHaveBeenCalledWith([pickedFolder], expect.objectContaining({ searchLocationPaths: [] }));
  });

  it.each([
    ['a whole repository option that is not true or false', { wholeRepository: 'no' }],
    ['a whole repository option that is null', { wholeRepository: null }]
  ])('rejects a request with %s', async (_label, options) => {
    await expect(findInFolders({ requestId: 'search-7', paths: [pickedFolder], ...options }, sender)).rejects.toThrow(
      'A folder search option must be true or false'
    );
    expect(findCollectionsInFolders).not.toHaveBeenCalled();
  });

  it.each([
    ['no request', undefined],
    ['no request id', { paths: [pickedFolder] }],
    ['a request id that is not a string', { requestId: 7, paths: [pickedFolder] }],
    ['an overlong request id', { requestId: 'x'.repeat(101), paths: [pickedFolder] }],
    ['no folders', { requestId: 'search-1', paths: [] }],
    ['folders that are not a list', { requestId: 'search-1', paths: pickedFolder }],
    ['a relative folder', { requestId: 'search-1', paths: ['picked'] }],
    ['a folder that is not a string', { requestId: 'search-1', paths: [42] }],
    ['too many folders', { requestId: 'search-1', paths: Array.from({ length: 1001 }, () => pickedFolder) }]
  ])('rejects a request with %s', async (_label, request) => {
    await expect(findInFolders(request, sender)).rejects.toThrow('A folder search needs');
    expect(findCollectionsInFolders).not.toHaveBeenCalled();
  });

  it('resolves with nothing when the search is cancelled', async () => {
    findCollectionsInFolders.mockImplementation((_paths, { signal }) => waitForAbort(signal));

    const search = findInFolders({ requestId: 'search-2', paths: [pickedFolder] }, sender);
    await untilSearchStarts();
    cancelSearch({ requestId: 'search-2' });

    await expect(search).resolves.toBeNull();
  });

  it('resolves with nothing when the search is cancelled while the search locations are read', async () => {
    findCollectionsInFolders.mockImplementation((_paths, { signal }) => waitForAbort(signal));

    const search = findInFolders({ requestId: 'search-10', paths: [pickedFolder] }, sender);
    cancelSearch({ requestId: 'search-10' });

    await expect(search).resolves.toBeNull();
  });

  it.each([
    ['reloads', 'did-navigate'],
    ['crashes', 'render-process-gone'],
    ['closes', 'destroyed']
  ])('resolves with nothing when the window %s during the search', async (_label, eventName) => {
    findCollectionsInFolders.mockImplementation((_paths, { signal }) => waitForAbort(signal));

    const search = findInFolders({ requestId: 'search-6', paths: [pickedFolder] }, sender);
    await untilSearchStarts();
    sender.emit(eventName);

    await expect(search).resolves.toBeNull();
  });

  it('stops listening to the window once the search has ended', async () => {
    findCollectionsInFolders.mockResolvedValue({ folders: [] });

    await findInFolders({ requestId: 'search-7', paths: [pickedFolder] }, sender);

    expect(sender.eventNames()).toEqual([]);
  });

  it('ties a search to the window that asked for it', async () => {
    findCollectionsInFolders.mockImplementation((_paths, { signal }) => waitForAbort(signal));
    registerCollectionSearchIpc();
    const [, handleSearch] = ipcMain.handle.mock.calls.find(([channel]) => channel === 'renderer:collection-search:find-in-folders');

    const search = handleSearch({ sender }, { requestId: 'search-8', paths: [pickedFolder] });
    await untilSearchStarts();
    sender.emit('did-navigate');

    await expect(search).resolves.toBeNull();
  });

  it('refuses a second search with an id that is still running', async () => {
    findCollectionsInFolders.mockImplementation((_paths, { signal }) => waitForAbort(signal));

    const first = findInFolders({ requestId: 'search-3', paths: [pickedFolder] }, sender);
    await expect(findInFolders({ requestId: 'search-3', paths: [pickedFolder] }, sender)).rejects.toThrow('already running');

    cancelSearch({ requestId: 'search-3' });
    await expect(first).resolves.toBeNull();
  });

  it('lets an id be used again once its search has ended', async () => {
    findCollectionsInFolders.mockResolvedValue({ folders: [] });

    await findInFolders({ requestId: 'search-4', paths: [pickedFolder] }, sender);

    await expect(findInFolders({ requestId: 'search-4', paths: [pickedFolder] }, sender)).resolves.toEqual({ folders: [] });
  });

  it('ignores a cancel for a search that is not running', () => {
    expect(() => cancelSearch({ requestId: 'unknown' })).not.toThrow();
    expect(() => cancelSearch(undefined)).not.toThrow();
  });

  it('passes on errors that are not a cancel', async () => {
    findCollectionsInFolders.mockRejectedValue(new Error('disk failure'));

    await expect(findInFolders({ requestId: 'search-5', paths: [pickedFolder] }, sender)).rejects.toThrow('disk failure');
  });
});
