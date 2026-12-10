const { isWSLPath } = require('./filesystem');

const POLLING_MODE = Object.freeze({
  // WSL, SMB shares and mapped network drives.
  REMOTE: Object.freeze({ name: 'remote', intervalMs: 2000 }),
  // Local filesystems that have exhausted native watch handles.
  LOCAL: Object.freeze({ name: 'local', intervalMs: 100 })
});

// ENOSPC / EMFILE: system limit for native file watchers reached.
// UNKNOWN: native watching fails on Windows network drives
// since Electron 43 (libuv 1.52).
const POLLING_FALLBACK_ERRORS = ['ENOSPC', 'EMFILE', 'UNKNOWN'];

const canFallbackToPolling = (error) =>
  POLLING_FALLBACK_ERRORS.includes(error?.code);

const getFallbackMode = (error) =>
  error?.code === 'UNKNOWN' ? POLLING_MODE.REMOTE : POLLING_MODE.LOCAL;

/**
 * Uses native file watching by default.
 * Polling is enabled for WSL paths or when a polling mode is passed.
 *
 * @param {string} watchPath
 * @param {object|null} [pollingMode]  a POLLING_MODE to force polling; null watches natively
 */
const getPollingOptions = (watchPath, pollingMode = null) => {
  // WSL always polls as remote. anything else polls only when a mode is given
  const mode = isWSLPath(watchPath) ? POLLING_MODE.REMOTE : pollingMode;

  // Native watching: leave the intervals unset so chokidar keeps its own defaults
  if (!mode) {
    return { usePolling: false };
  }

  return {
    usePolling: true,
    interval: mode.intervalMs,
    binaryInterval: mode.intervalMs
  };
};

const getWatchErrorMessage = (error, watchPath) => {
  if (error?.code === 'UNKNOWN') {
    return `Native file watching failed for ${watchPath}. This usually happens on network drives.`;
  }

  const message = `${error?.code}: System limit for file watchers or open files reached for ${watchPath}.`;

  // EMFILE also happens on macOS and Windows, where this command does not exist
  if (process.platform !== 'linux') {
    return message;
  }

  return `${message} Raise it with "echo fs.inotify.max_user_watches=524288 | sudo tee -a /etc/sysctl.conf && sudo sysctl -p".`;
};

/**
 * Handles watcher errors to prevent the main process from crashing.
 * Restarts the watcher with polling when native watching fails
 * with a recoverable error.
 */
const addPollingFallback = (watcher, {
  watchPath,
  isPolling = false,
  restart: restartWatcher
}) => {
  let hasRestarted = false;

  watcher.on('error', (error) => {
    const canRestart
      = !hasRestarted
        && !isPolling
        && restartWatcher
        && canFallbackToPolling(error);

    if (!canRestart) {
      console.error(`An error occurred in the watcher for: ${watchPath}`, error);
      return;
    }

    // Multiple paths can emit errors. Restart only once.
    hasRestarted = true;
    watcher.close();

    console.error(
      getWatchErrorMessage(error, watchPath),
      'Retrying with polling. This will be slower.'
    );

    restartWatcher(getFallbackMode(error));
  });
};

module.exports = {
  POLLING_MODE,
  canFallbackToPolling,
  getFallbackMode,
  getPollingOptions,
  addPollingFallback
};
