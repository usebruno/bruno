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

  it('does not create watchers for a workspace removed before its setup ran', () => {
    workspaceWatcher.addWatcher(win, workspacePath);
    workspaceWatcher.removeWatcher(workspacePath);
    jest.advanceTimersByTime(100);

    expect(chokidar.watch).not.toHaveBeenCalled();
    expect(workspaceWatcher.hasWatcher(workspacePath)).toBe(false);
  });
});
