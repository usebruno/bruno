const path = require('path');

const createdWatchers = [];

jest.mock('chokidar', () => ({
  watch: jest.fn((watchPath, options) => {
    const handlers = {};
    const watcher = {
      watchPath,
      options,
      handlers,
      on: jest.fn((event, handler) => {
        handlers[event] = handler;
        return watcher;
      }),
      close: jest.fn()
    };
    createdWatchers.push(watcher);
    return watcher;
  })
}));

jest.mock('fs', () => ({
  ...jest.requireActual('fs'),
  existsSync: jest.fn(() => true)
}));

jest.mock('@usebruno/filestore', () => ({
  parseEnvironment: jest.fn()
}));

jest.mock('@usebruno/common/utils', () => ({
  parseValueByDataType: jest.fn()
}));

jest.mock('@usebruno/mock-server', () => ({
  getMocksDirPath: jest.fn((workspacePath) => require('path').join(workspacePath, 'mocks')),
  getMockServerFromFile: jest.fn(),
  getMockServerUid: jest.fn(),
  invalidateMockServerFile: jest.fn(),
  removeMockServerFileFromCache: jest.fn()
}));

jest.mock('../utils/common', () => ({
  generateUidBasedOnHash: jest.fn(() => 'uid'),
  uuid: jest.fn(() => 'uuid')
}));

jest.mock('../utils/workspace-config', () => ({
  getWorkspaceUid: jest.fn(() => 'workspace-uid'),
  normalizeWorkspaceConfig: jest.fn((config) => config)
}));

jest.mock('../utils/encryption', () => ({
  decryptStringSafe: jest.fn()
}));

jest.mock('../store/env-secrets', () => jest.fn().mockImplementation(() => ({})));

jest.mock('./dotenv-watcher', () => ({
  addWorkspaceWatcher: jest.fn(),
  removeWorkspaceWatcher: jest.fn(),
  closeAll: jest.fn()
}));

const chokidar = require('chokidar');
const { POLLING_MODE } = require('../utils/watcher');
const WorkspaceWatcher = require('./workspace-watcher');

const workspacePath = path.join('U:', 'bruno', 'MyWorkspace');
const workspaceFilePath = path.join(workspacePath, 'workspace.yml');
const environmentsGlob = path.join(workspacePath, 'environments', '*.yml');

const watchersFor = (watchPath) => createdWatchers.filter((watcher) => watcher.watchPath === watchPath);

describe('WorkspaceWatcher', () => {
  let workspaceWatcher;
  const win = { isDestroyed: () => false, webContents: { send: jest.fn() } };

  beforeEach(() => {
    jest.useFakeTimers();
    jest.spyOn(console, 'error').mockImplementation(() => {});
    workspaceWatcher = new WorkspaceWatcher();
  });

  afterEach(() => {
    workspaceWatcher.closeAllWatchers();
    createdWatchers.length = 0;
    jest.useRealTimers();
    jest.restoreAllMocks();
    jest.clearAllMocks();
  });

  it('restarts once with polling when every sub-watcher fails on a network share', () => {
    workspaceWatcher.addWatcher(win, workspacePath);
    jest.advanceTimersByTime(100);

    const [nativeFileWatcher] = watchersFor(workspaceFilePath);
    const [nativeEnvWatcher] = watchersFor(environmentsGlob);
    expect(nativeFileWatcher.options.usePolling).toBe(false);

    // both fail before the delayed restart has run: each asks for its own restart
    nativeFileWatcher.handlers.error({ code: 'UNKNOWN' });
    nativeEnvWatcher.handlers.error({ code: 'UNKNOWN' });
    jest.advanceTimersByTime(100);

    // one native + one polling watcher each; a second polling set would be leaked, never closed
    expect(watchersFor(workspaceFilePath)).toHaveLength(2);
    expect(watchersFor(environmentsGlob)).toHaveLength(2);

    const pollingFileWatcher = watchersFor(workspaceFilePath)[1];
    expect(pollingFileWatcher.options.usePolling).toBe(true);
    expect(pollingFileWatcher.options.interval).toBe(POLLING_MODE.REMOTE.intervalMs);
    expect(workspaceWatcher.watchers[workspacePath]).toBe(pollingFileWatcher);
  });

  it('replays existing files and reloads workspace.yml after a recovery, but not on a normal start', () => {
    const fs = require('fs');
    const mocksGlob = path.join(workspacePath, 'mocks', '*.yml');
    const configUpdates = () => win.webContents.send.mock.calls.filter(([channel]) => channel === 'main:workspace-config-updated');
    jest.spyOn(fs, 'readFileSync').mockImplementation((pathname) => {
      if (String(pathname).endsWith('workspace.yml')) return 'info:\n  type: workspace\nname: My Workspace\n';
      throw new Error(`unexpected read: ${pathname}`);
    });

    workspaceWatcher.addWatcher(win, workspacePath);
    jest.advanceTimersByTime(100);

    // normal start: the files were already loaded when the workspace opened
    expect(watchersFor(environmentsGlob)[0].options.ignoreInitial).toBe(true);
    expect(watchersFor(mocksGlob)[0].options.ignoreInitial).toBe(true);
    expect(configUpdates()).toHaveLength(0);

    watchersFor(workspaceFilePath)[0].handlers.error({ code: 'UNKNOWN' });
    jest.advanceTimersByTime(100);

    // recovery: edits made while no watcher was running must not be lost
    expect(watchersFor(environmentsGlob)[1].options.ignoreInitial).toBe(false);
    const mockWatchers = watchersFor(mocksGlob);
    expect(mockWatchers[mockWatchers.length - 1].options.ignoreInitial).toBe(false);
    expect(configUpdates()).toHaveLength(1);
    expect(configUpdates()[0]).toEqual([
      'main:workspace-config-updated',
      workspacePath,
      'workspace-uid',
      expect.objectContaining({ name: 'My Workspace' })
    ]);
  });

  describe('mocks watcher', () => {
    const fs = require('fs');
    const mocksDir = path.join(workspacePath, 'mocks');
    const mocksGlob = path.join(mocksDir, '*.yml');

    afterEach(() => {
      fs.existsSync.mockImplementation(() => true);
    });

    it('rebuilds itself with polling after its own failure, leaving the other watchers alone', () => {
      workspaceWatcher.addWatcher(win, workspacePath);
      jest.advanceTimersByTime(100);
      expect(watchersFor(mocksGlob)[0].options.usePolling).toBe(false);

      watchersFor(mocksGlob)[0].handlers.error({ code: 'UNKNOWN' });

      expect(watchersFor(mocksGlob)[0].close).toHaveBeenCalled();
      expect(watchersFor(mocksGlob)).toHaveLength(2);
      expect(watchersFor(mocksGlob)[1].options).toMatchObject({
        usePolling: true,
        interval: POLLING_MODE.REMOTE.intervalMs,
        ignoreInitial: false
      });
      expect(workspaceWatcher.mockServerWatchers[workspacePath]).toBe(watchersFor(mocksGlob)[1]);
      expect(watchersFor(workspaceFilePath)).toHaveLength(1);
    });

    it('rebuilds the watcher waiting for the mocks folder, and keeps polling once the folder appears', () => {
      fs.existsSync.mockImplementation((pathname) => pathname !== mocksDir);

      workspaceWatcher.addWatcher(win, workspacePath);
      jest.advanceTimersByTime(100);
      expect(watchersFor(mocksDir)).toHaveLength(1);

      watchersFor(mocksDir)[0].handlers.error({ code: 'UNKNOWN' });

      expect(watchersFor(mocksDir)).toHaveLength(2);
      expect(watchersFor(mocksDir)[1].options.usePolling).toBe(true);

      // the folder is created: the real mocks watcher takes over, still polling
      fs.existsSync.mockImplementation(() => true);
      watchersFor(mocksDir)[1].handlers.addDir(mocksDir);

      expect(watchersFor(mocksGlob)).toHaveLength(1);
      expect(watchersFor(mocksGlob)[0].options.usePolling).toBe(true);
    });
  });

  it('does not create watchers for a workspace removed before its setup ran', () => {
    workspaceWatcher.addWatcher(win, workspacePath);
    workspaceWatcher.removeWatcher(workspacePath);
    jest.advanceTimersByTime(100);

    expect(chokidar.watch).not.toHaveBeenCalled();
    expect(workspaceWatcher.hasWatcher(workspacePath)).toBe(false);
  });
});
