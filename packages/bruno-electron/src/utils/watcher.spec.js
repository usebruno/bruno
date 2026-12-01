jest.mock('./filesystem', () => ({
  isWSLPath: jest.fn(() => false)
}));

const { isWSLPath } = require('./filesystem');
const {
  REMOTE_FS_POLLING_INTERVAL_MS,
  isRecoverableWatchError,
  pollingOptions,
  attachPollingFallback
} = require('./watcher');

const createWatcher = () => {
  const handlers = {};
  return {
    handlers,
    on: jest.fn((event, handler) => {
      handlers[event] = handler;
    }),
    close: jest.fn()
  };
};

describe('watcher utils', () => {
  beforeEach(() => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
    isWSLPath.mockReturnValue(false);
  });

  describe('isRecoverableWatchError', () => {
    it.each(['ENOSPC', 'EMFILE', 'UNKNOWN'])('treats %s as recoverable by polling', (code) => {
      expect(isRecoverableWatchError({ code })).toBe(true);
    });

    it.each([{ code: 'ENOENT' }, { code: undefined }, undefined, null])('leaves %p alone', (error) => {
      expect(isRecoverableWatchError(error)).toBe(false);
    });
  });

  describe('pollingOptions', () => {
    it('watches natively on an ordinary local path', () => {
      expect(pollingOptions('/home/user/collection')).toEqual({
        usePolling: false,
        interval: REMOTE_FS_POLLING_INTERVAL_MS
      });
    });

    it('polls when forced, which is how a failed watcher restarts', () => {
      expect(pollingOptions('U:\\bruno\\collection', true).usePolling).toBe(true);
    });

    it('polls WSL and UNC paths without waiting for a failure', () => {
      isWSLPath.mockReturnValue(true);
      expect(pollingOptions('\\\\server\\share\\collection').usePolling).toBe(true);
    });

    it('polls slowly enough that a network round-trip per file is affordable', () => {
      expect(REMOTE_FS_POLLING_INTERVAL_MS).toBe(2000);
    });
  });

  describe('attachPollingFallback', () => {
    it('closes the failed watcher and restarts it with polling', () => {
      const watcher = createWatcher();
      const restart = jest.fn();
      attachPollingFallback(watcher, { watchPath: 'U:\\collection', restart });

      watcher.handlers.error({ code: 'UNKNOWN' });

      expect(watcher.close).toHaveBeenCalledTimes(1);
      expect(restart).toHaveBeenCalledTimes(1);
    });

    it('restarts only once however many paths fail', () => {
      const watcher = createWatcher();
      const restart = jest.fn();
      attachPollingFallback(watcher, { watchPath: 'U:\\collection', restart });

      watcher.handlers.error({ code: 'UNKNOWN' });
      watcher.handlers.error({ code: 'UNKNOWN' });
      watcher.handlers.error({ code: 'ENOSPC' });

      expect(restart).toHaveBeenCalledTimes(1);
    });

    it('does not restart a watcher that is already polling', () => {
      const watcher = createWatcher();
      const restart = jest.fn();
      attachPollingFallback(watcher, { watchPath: 'U:\\collection', isPolling: true, restart });

      watcher.handlers.error({ code: 'UNKNOWN' });

      expect(restart).not.toHaveBeenCalled();
      expect(watcher.close).not.toHaveBeenCalled();
    });

    it('logs but does not restart on an error polling cannot fix', () => {
      const watcher = createWatcher();
      const restart = jest.fn();
      attachPollingFallback(watcher, { watchPath: 'U:\\collection', restart });

      watcher.handlers.error({ code: 'ENOENT' });

      expect(restart).not.toHaveBeenCalled();
      expect(console.error).toHaveBeenCalled();
    });

    it('registers an error listener even with no restart, so chokidar cannot crash the main process', () => {
      const watcher = createWatcher();
      attachPollingFallback(watcher, { watchPath: 'U:\\collection' });

      expect(watcher.on).toHaveBeenCalledWith('error', expect.any(Function));
      expect(() => watcher.handlers.error({ code: 'UNKNOWN' })).not.toThrow();
    });
  });
});
