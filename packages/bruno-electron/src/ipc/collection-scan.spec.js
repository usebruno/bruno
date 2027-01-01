const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

jest.mock('electron', () => ({
  ipcMain: { handle: jest.fn() },
  utilityProcess: { fork: jest.fn() },
  app: { getPath: jest.fn() }
}));
jest.mock('../store/preferences', () => ({
  getPreferences: jest.fn()
}));
jest.mock('../store/default-workspace', () => ({
  defaultWorkspaceManager: { getDefaultWorkspacePath: jest.fn() }
}));
jest.mock('../store/last-opened-workspaces', () => jest.fn());
jest.mock('../services/recent-collections', () => ({
  list: jest.fn()
}));
jest.mock('../services/local-collections', () => ({
  replace: jest.fn(),
  list: jest.fn()
}));
jest.mock('../services/transient', () => ({
  transientManager: { getRootDirectory: () => '/app-data/tmp/transient' }
}));

const { ipcMain, utilityProcess, app } = require('electron');
const { getPreferences } = require('../store/preferences');
const { defaultWorkspaceManager } = require('../store/default-workspace');
const LastOpenedWorkspaces = require('../store/last-opened-workspaces');
const recentCollections = require('../services/recent-collections');
const localCollections = require('../services/local-collections');
const { SCANNER_ENTRY } = require('../services/collection-scan');
const { startCollectionScan, cancelCollectionScan, stopCollectionScan, readSearchLocationPaths, registerCollectionScanIpc } = require('./collection-scan');

const originalPlatform = Object.getOwnPropertyDescriptor(process, 'platform');

const idOf = (folderPath) => (process.platform === 'win32' ? folderPath.toLowerCase() : folderPath);

const toLocation = (folderPath, kind) => ({ id: idOf(path.resolve(folderPath)), path: path.resolve(folderPath), kind });

const hostSystemRoot = process.platform === 'win32' ? `${process.env.SystemDrive || 'C:'}\\` : '/';

const runOn = (platform, env) => {
  Object.defineProperty(process, 'platform', { value: platform });
  jest.replaceProperty(process, 'env', env);
};

const createChild = () => Object.assign(new EventEmitter(), { postMessage: jest.fn(), kill: jest.fn(() => true) });

const createWindow = () => ({
  isDestroyed: jest.fn(() => false),
  webContents: Object.assign(new EventEmitter(), { send: jest.fn() })
});

const payments = { path: '/work/payments', name: 'Payments', mtime: 1, locationId: '/work' };

describe('collection scan IPC', () => {
  let tempRoot;
  let at;
  let child;
  let mainWindow;

  beforeAll(() => {
    tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'bruno-collection-scan-ipc-'));
    at = (...segments) => path.join(tempRoot, ...segments);
    [['bruno'], ['documents', 'bruno'], ['workspaces', 'default'], ['workspaces', 'team']].forEach((segments) => {
      fs.mkdirSync(at(...segments), { recursive: true });
    });
    fs.writeFileSync(at('workspaces', 'notes.txt'), '');
  });

  afterAll(() => {
    fs.rmSync(tempRoot, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  });

  beforeEach(() => {
    jest.clearAllMocks();
    child = createChild();
    utilityProcess.fork.mockReturnValue(child);
    app.getPath.mockImplementation((name) => at(name));
    getPreferences.mockReturnValue({
      general: { defaultLocation: at('bruno') },
      openCollection: { searchFolders: [at('projects')], searchWholeComputer: true }
    });
    defaultWorkspaceManager.getDefaultWorkspacePath.mockReturnValue(at('workspaces', 'default'));
    LastOpenedWorkspaces.mockImplementation(() => ({
      getAll: () => [at('workspaces', 'team'), at('workspaces', 'gone'), at('workspaces', 'notes.txt')]
    }));
    recentCollections.list.mockReturnValue([{ path: '/elsewhere/api', name: 'API', openedAt: 1700000000000, removedAt: null }]);
    mainWindow = createWindow();
    registerCollectionScanIpc(mainWindow);
  });

  afterEach(() => {
    Object.defineProperty(process, 'platform', originalPlatform);
    jest.restoreAllMocks();
  });

  it('registers start and cancel channels that start and cancel a scan', async () => {
    expect(ipcMain.handle.mock.calls.map(([channel]) => channel)).toEqual([
      'renderer:collection-scan:start',
      'renderer:collection-scan:cancel'
    ]);

    const [[, start], [, cancel]] = ipcMain.handle.mock.calls;
    await expect(start({}, { scanId: 'scan-1' })).resolves.toEqual({ locations: expect.any(Array) });
    cancel({}, { scanId: 'scan-1' });

    expect(utilityProcess.fork).toHaveBeenCalledTimes(1);
    expect(child.kill).toHaveBeenCalledTimes(1);
  });

  it('forks the scanner entry with its service name, inherited output and four libuv threads', async () => {
    await startCollectionScan({ scanId: 'scan-1' });

    expect(utilityProcess.fork).toHaveBeenCalledWith(SCANNER_ENTRY, [], {
      serviceName: 'Bruno collection scan',
      stdio: 'inherit',
      env: { ...process.env, UV_THREADPOOL_SIZE: '4' }
    });
  });

  it('scans the default location, Documents, the workspace folders that exist, the search folders, home and the rest of the computer', async () => {
    const locations = [
      toLocation(at('bruno'), 'default-location'),
      toLocation(at('documents', 'bruno'), 'documents'),
      toLocation(at('workspaces', 'default'), 'workspace'),
      toLocation(at('workspaces', 'team'), 'workspace'),
      toLocation(at('projects'), 'user'),
      toLocation(os.homedir(), 'home'),
      { id: 'computer', path: hostSystemRoot, kind: 'computer' }
    ];

    await expect(startCollectionScan({ scanId: 'scan-1' })).resolves.toEqual({ locations });

    expect(child.postMessage).toHaveBeenCalledWith({
      locations,
      recents: [{ path: '/elsewhere/api', name: 'API' }],
      excludedPaths: ['/app-data/tmp/transient'],
      homePath: os.homedir(),
      knownFolders: [at('desktop'), at('documents'), at('downloads')]
    });
  });

  it('lists the folders My computer searches without the home folder and the rest of the computer', async () => {
    await expect(readSearchLocationPaths()).resolves.toEqual([
      at('bruno'),
      at('documents', 'bruno'),
      at('workspaces', 'default'),
      at('workspaces', 'team'),
      at('projects')
    ]);
  });

  it('searches the real home folder of a snap on Linux, and passes it to the scanner', async () => {
    runOn('linux', { ...process.env, SNAP_REAL_HOME: at('real-home') });

    const { locations } = await startCollectionScan({ scanId: 'scan-1' });

    expect(locations.filter((location) => ['home', 'computer'].includes(location.kind))).toEqual([
      toLocation(at('real-home'), 'home'),
      { id: 'computer', path: '/', kind: 'computer' }
    ]);
    expect(child.postMessage).toHaveBeenCalledWith(expect.objectContaining({ homePath: at('real-home') }));
  });

  it('uses the home folder of the account outside Linux even when SNAP_REAL_HOME is set', async () => {
    runOn('darwin', { ...process.env, SNAP_REAL_HOME: at('real-home') });

    await startCollectionScan({ scanId: 'scan-1' });

    expect(child.postMessage).toHaveBeenCalledWith(expect.objectContaining({ homePath: os.homedir() }));
  });

  it.each([
    ['the system drive', { SystemDrive: 'D:' }, 'D:\\'],
    ['drive C when the system drive is not set', {}, 'C:\\']
  ])('searches the rest of the computer from %s on Windows', async (_label, env, systemRoot) => {
    runOn('win32', env);

    const { locations } = await startCollectionScan({ scanId: 'scan-1' });

    expect(locations[locations.length - 1]).toEqual({ id: 'computer', path: systemRoot, kind: 'computer' });
  });

  it('scans without recents when the database cannot be read', async () => {
    recentCollections.list.mockImplementation(() => {
      throw new Error('The database is unavailable');
    });

    await expect(startCollectionScan({ scanId: 'scan-1' })).resolves.toEqual({ locations: expect.any(Array) });

    expect(child.postMessage).toHaveBeenCalledWith(expect.objectContaining({ recents: [] }));
  });

  it.each([
    ['no request', undefined],
    ['no scan id', {}],
    ['a scan id that is not a string', { scanId: ['scan-1'] }],
    ['an empty scan id', { scanId: '' }],
    ['an overlong scan id', { scanId: 'x'.repeat(101) }]
  ])('refuses a start with %s', async (_label, request) => {
    await expect(startCollectionScan(request)).rejects.toThrow('A collection scan needs a scan id');

    expect(utilityProcess.fork).not.toHaveBeenCalled();
  });

  it('relays the scan to the window, and sends nothing once the window is destroyed', async () => {
    await startCollectionScan({ scanId: 'scan-1' });

    child.emit('message', { type: 'batch', collections: [payments] });
    mainWindow.isDestroyed.mockReturnValue(true);
    child.emit('message', { type: 'done', locations: [] });

    expect(mainWindow.webContents.send.mock.calls).toEqual([
      ['main:collection-scan:batch', { scanId: 'scan-1', collections: [payments] }]
    ]);
  });

  it('saves the collections of a finished scan for the next time My computer opens', async () => {
    await startCollectionScan({ scanId: 'scan-1' });

    child.emit('message', { type: 'batch', collections: [payments] });
    child.emit('message', { type: 'done', locations: [] });

    expect(localCollections.replace).toHaveBeenCalledWith([payments]);
  });

  it('answers with the saved collections when asked for them, all of them while the whole computer is searched', async () => {
    const saved = [{ path: '/work/payments', name: 'Payments', mtime: 1 }, { path: '/elsewhere/api', name: 'API', mtime: 0 }];
    localCollections.list.mockReturnValue(saved);

    await expect(startCollectionScan({ scanId: 'scan-1', includeStoredCollections: true })).resolves.toEqual({
      locations: expect.any(Array),
      storedCollections: saved
    });
    expect(localCollections.list).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['not asked for', { scanId: 'scan-1' }],
    ['asked for with a value that is not true', { scanId: 'scan-1', includeStoredCollections: 'true' }]
  ])('reads no saved collections when they are %s', async (_label, request) => {
    await expect(startCollectionScan(request)).resolves.toEqual({ locations: expect.any(Array) });

    expect(localCollections.list).not.toHaveBeenCalled();
  });

  it.each([
    ['navigates', 'did-navigate', [{}, 'http://localhost:3000/', 200, 'OK']],
    ['loses its renderer', 'render-process-gone', [{}, { reason: 'crashed', exitCode: 1 }]]
  ])('stops the scan when the window %s', async (_label, event, args) => {
    await startCollectionScan({ scanId: 'scan-1' });

    mainWindow.webContents.emit(event, ...args);

    expect(child.kill).toHaveBeenCalledTimes(1);
    child.emit('exit', 0);
    expect(mainWindow.webContents.send).not.toHaveBeenCalled();
  });

  it('cancels only the scan that is running', async () => {
    await startCollectionScan({ scanId: 'scan-1' });

    cancelCollectionScan({ scanId: 'scan-2' });
    cancelCollectionScan(undefined);
    expect(child.kill).not.toHaveBeenCalled();

    cancelCollectionScan({ scanId: 'scan-1' });
    expect(child.kill).toHaveBeenCalledTimes(1);
  });

  it('stops the running scan on quit', async () => {
    await startCollectionScan({ scanId: 'scan-1' });

    stopCollectionScan();

    expect(child.kill).toHaveBeenCalledTimes(1);
  });

  it('does nothing on quit before the scan IPC is registered', () => {
    jest.isolateModules(() => {
      const { stopCollectionScan: stopBeforeRegistering } = require('./collection-scan');

      expect(() => stopBeforeRegistering()).not.toThrow();
    });
  });
});
