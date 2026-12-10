jest.mock('./filesystem', () => ({
  isWSLPath: jest.fn(() => false)
}));

const { isWSLPath } = require('./filesystem');
const {
  POLLING_MODE,
  canFallbackToPolling,
  getFallbackMode,
  getPollingOptions,
  addPollingFallback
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

  describe('canFallbackToPolling', () => {
    it.each(['ENOSPC', 'EMFILE', 'UNKNOWN'])('treats %s as recoverable by polling', (code) => {
      expect(canFallbackToPolling({ code })).toBe(true);
    });

    it.each([{ code: 'ENOENT' }, { code: undefined }, undefined, null])('leaves %p alone', (error) => {
      expect(canFallbackToPolling(error)).toBe(false);
    });
  });

  describe('getFallbackMode', () => {
    it('treats UNKNOWN as a remote filesystem', () => {
      expect(getFallbackMode({ code: 'UNKNOWN' })).toBe(POLLING_MODE.REMOTE);
    });

    it.each(['ENOSPC', 'EMFILE'])('treats %s as a local disk out of watch handles', (code) => {
      expect(getFallbackMode({ code })).toBe(POLLING_MODE.LOCAL);
    });
  });

  describe('getPollingOptions', () => {
    it('watches natively on an ordinary local path, leaving the intervals to chokidar', () => {
      expect(getPollingOptions('/home/user/collection')).toEqual({ usePolling: false });
    });

    it('watches natively when callers pass the old `false`', () => {
      expect(getPollingOptions('/home/user/collection', false)).toEqual({ usePolling: false });
    });

    it('polls a network share slowly, binary files included', () => {
      expect(getPollingOptions('U:\\bruno\\collection', POLLING_MODE.REMOTE)).toEqual({
        usePolling: true,
        interval: POLLING_MODE.REMOTE.intervalMs,
        binaryInterval: POLLING_MODE.REMOTE.intervalMs
      });
    });

    it('polls a local disk that ran out of watch handles fast', () => {
      expect(getPollingOptions('/home/user/collection', POLLING_MODE.LOCAL)).toEqual({
        usePolling: true,
        interval: POLLING_MODE.LOCAL.intervalMs,
        binaryInterval: POLLING_MODE.LOCAL.intervalMs
      });
    });

    it('polls slowly from the start when isWSLPath matches the path', () => {
      isWSLPath.mockReturnValue(true);
      expect(getPollingOptions('\\\\server\\share\\collection')).toEqual({
        usePolling: true,
        interval: POLLING_MODE.REMOTE.intervalMs,
        binaryInterval: POLLING_MODE.REMOTE.intervalMs
      });
    });

    it('keeps a WSL path on the slow interval even when the restart reason is local', () => {
      isWSLPath.mockReturnValue(true);
      expect(getPollingOptions('\\\\wsl.localhost\\Ubuntu\\c', POLLING_MODE.LOCAL).interval).toBe(POLLING_MODE.REMOTE.intervalMs);
    });
  });

  describe('addPollingFallback', () => {
    it('closes the failed watcher and restarts it with polling', () => {
      const watcher = createWatcher();
      const restart = jest.fn();
      addPollingFallback(watcher, { watchPath: 'U:\\collection', restart });

      watcher.handlers.error({ code: 'UNKNOWN' });

      expect(watcher.close).toHaveBeenCalledTimes(1);
      expect(restart).toHaveBeenCalledWith(POLLING_MODE.REMOTE);
    });

    it('restarts with the local polling mode when the watch limit is hit', () => {
      const watcher = createWatcher();
      const restart = jest.fn();
      addPollingFallback(watcher, { watchPath: '/home/user/collection', restart });

      watcher.handlers.error({ code: 'EMFILE' });

      expect(restart).toHaveBeenCalledWith(POLLING_MODE.LOCAL);
    });

    it('restarts only once however many paths fail', () => {
      const watcher = createWatcher();
      const restart = jest.fn();
      addPollingFallback(watcher, { watchPath: 'U:\\collection', restart });

      watcher.handlers.error({ code: 'UNKNOWN' });
      watcher.handlers.error({ code: 'UNKNOWN' });
      watcher.handlers.error({ code: 'ENOSPC' });

      expect(restart).toHaveBeenCalledTimes(1);
    });

    it('does not restart a watcher that is already polling', () => {
      const watcher = createWatcher();
      const restart = jest.fn();
      addPollingFallback(watcher, { watchPath: 'U:\\collection', isPolling: true, restart });

      watcher.handlers.error({ code: 'UNKNOWN' });

      expect(restart).not.toHaveBeenCalled();
      expect(watcher.close).not.toHaveBeenCalled();
    });

    it('logs but does not restart on an error polling cannot fix', () => {
      const watcher = createWatcher();
      const restart = jest.fn();
      addPollingFallback(watcher, { watchPath: 'U:\\collection', restart });

      watcher.handlers.error({ code: 'ENOENT' });

      expect(restart).not.toHaveBeenCalled();
      expect(console.error).toHaveBeenCalled();
    });

    describe('watch-limit message', () => {
      const originalPlatform = process.platform;
      const setPlatform = (platform) => Object.defineProperty(process, 'platform', { value: platform });
      const loggedMessage = () => console.error.mock.calls.map((args) => args.join(' ')).join('\n');

      afterEach(() => setPlatform(originalPlatform));

      it('shows the inotify sysctl hint on Linux', () => {
        setPlatform('linux');
        const watcher = createWatcher();
        addPollingFallback(watcher, { watchPath: '/home/user/collection', restart: jest.fn() });

        watcher.handlers.error({ code: 'ENOSPC' });

        expect(loggedMessage()).toContain('fs.inotify.max_user_watches');
      });

      it.each(['darwin', 'win32'])('leaves the Linux-only sysctl hint out on %s', (platform) => {
        setPlatform(platform);
        const watcher = createWatcher();
        addPollingFallback(watcher, { watchPath: '/Users/me/collection', restart: jest.fn() });

        watcher.handlers.error({ code: 'EMFILE' });

        expect(loggedMessage()).toContain('EMFILE');
        expect(loggedMessage()).not.toContain('sysctl');
      });
    });

    it('registers an error listener even with no restart, so chokidar cannot crash the main process', () => {
      const watcher = createWatcher();
      addPollingFallback(watcher, { watchPath: 'U:\\collection' });

      expect(watcher.on).toHaveBeenCalledWith('error', expect.any(Function));
      expect(() => watcher.handlers.error({ code: 'UNKNOWN' })).not.toThrow();
    });
  });
});
