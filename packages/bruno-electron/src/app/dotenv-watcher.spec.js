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

jest.mock('@usebruno/filestore', () => ({
  parseDotEnv: jest.fn(() => ({}))
}));

jest.mock('../store/process-env', () => ({
  setDotEnvVars: jest.fn(),
  clearDotEnvVars: jest.fn(),
  setWorkspaceDotEnvVars: jest.fn(),
  clearWorkspaceDotEnvVars: jest.fn()
}));

const { POLLING_MODE } = require('../utils/watcher');
const dotEnvWatcher = require('./dotenv-watcher');

const workspacePath = path.resolve('/Volumes/share/bruno/MyWorkspace');
const collectionPath = path.join(workspacePath, 'collections', 'WeatherMS');
const win = { webContents: { send: jest.fn() } };

describe('DotEnvWatcher', () => {
  beforeEach(() => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    dotEnvWatcher.removeCollectionWatcher(collectionPath);
    dotEnvWatcher.removeWorkspaceWatcher(workspacePath);
    createdWatchers.length = 0;
    jest.restoreAllMocks();
    jest.clearAllMocks();
  });

  describe.each([
    ['collection', () => dotEnvWatcher.addCollectionWatcher(win, collectionPath, 'collection-uid')],
    ['workspace', () => dotEnvWatcher.addWorkspaceWatcher(win, workspacePath, 'workspace-uid')]
  ])('%s .env watcher', (_kind, addWatcher) => {
    it('watches natively at first', () => {
      addWatcher();

      expect(createdWatchers).toHaveLength(1);
      expect(createdWatchers[0].options.usePolling).toBe(false);
    });

    it('rebuilds once with slow polling on a network drive (UNKNOWN)', () => {
      addWatcher();

      createdWatchers[0].handlers.error({ code: 'UNKNOWN' });
      // chokidar reports a failure per path. only the first one rebuilds
      createdWatchers[0].handlers.error({ code: 'UNKNOWN' });

      expect(createdWatchers[0].close).toHaveBeenCalled();
      expect(createdWatchers).toHaveLength(2);
      expect(createdWatchers[1].options).toMatchObject({
        usePolling: true,
        interval: POLLING_MODE.REMOTE.intervalMs,
        binaryInterval: POLLING_MODE.REMOTE.intervalMs
      });
    });

    it('rebuilds with fast polling when out of watch handles (ENOSPC)', () => {
      addWatcher();

      createdWatchers[0].handlers.error({ code: 'ENOSPC' });

      expect(createdWatchers[1].options).toMatchObject({
        usePolling: true,
        interval: POLLING_MODE.LOCAL.intervalMs
      });
    });

    it('does not rebuild the polling watcher when it fails too', () => {
      addWatcher();
      createdWatchers[0].handlers.error({ code: 'UNKNOWN' });

      createdWatchers[1].handlers.error({ code: 'UNKNOWN' });

      expect(createdWatchers).toHaveLength(2);
      expect(console.error).toHaveBeenCalled();
    });
  });

  it('polls from the start when the parent watcher already fell back', () => {
    dotEnvWatcher.addCollectionWatcher(win, collectionPath, 'collection-uid', POLLING_MODE.REMOTE);

    expect(createdWatchers).toHaveLength(1);
    expect(createdWatchers[0].options).toMatchObject({
      usePolling: true,
      interval: POLLING_MODE.REMOTE.intervalMs
    });
  });
});
