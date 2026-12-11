const { isWSLPath } = require('./filesystem');

// Verbose watcher logging for debugging file watching (e.g. on network drives).
// Enable by starting Bruno with BRUNO_DEBUG_WATCHER=1.
const isWatcherDebugEnabled = () => /^(1|true|yes)$/i.test(process.env.BRUNO_DEBUG_WATCHER || '');

const debugWatcher = (...args) => {
  if (isWatcherDebugEnabled()) {
    console.log(`[watcher ${new Date().toISOString()}]`, ...args);
  }
};

// Who called the function that logs this: a few stack frames, to find out what created or closed a watcher
const callerStack = () => (new Error().stack || '').split('\n').slice(3, 7).map((line) => line.trim()).join(' <- ');

const POLLING_MODE = Object.freeze({
  // Poll less frequently on WSL and network drives to reduce network overhead.
  REMOTE: Object.freeze({ name: 'remote', intervalMs: 2000, binaryIntervalMs: 2000 }),

  // Poll faster on local filesystems, keeping chokidar's default binary interval.
  LOCAL: Object.freeze({ name: 'local', intervalMs: 100, binaryIntervalMs: 300 })
});

// ENOSPC / EMFILE: system limit for native file watchers reached.
// UNKNOWN: native watching can fail on Windows network drives since Electron 43 (libuv 1.52).
// Since UNKNOWN can also represent other OS errors, we allow polling for all such failures.
// Once enabled, polling remains active until the watcher is recreated.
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
    binaryInterval: mode.binaryIntervalMs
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
const addPollingFallback = (watcher, { watchPath, isPolling = false, restart }) => {
  let hasRestarted = false;

  watcher.on('error', (error) => {
    const canRestart = !hasRestarted && !isPolling && Boolean(restart) && canFallbackToPolling(error);
    debugWatcher('error', {
      watchPath,
      code: error?.code,
      errno: error?.errno,
      syscall: error?.syscall,
      path: error?.path,
      decision: canRestart ? 'restart with polling' : 'log only',
      hasRestarted,
      isPolling
    });

    if (!canRestart) {
      console.error(`An error occurred in the watcher for: ${watchPath}`, error);
      return;
    }

    // Multiple paths can emit errors. Restart only once.
    hasRestarted = true;
    watcher.close();

    const fallbackMode = getFallbackMode(error);
    console.error(
      getWatchErrorMessage(error, watchPath),
      `Retrying with polling (${fallbackMode.name}, every ${fallbackMode.intervalMs} ms). This will be slower.`
    );

    restart(fallbackMode);
  });
};

module.exports = {
  POLLING_MODE,
  isWatcherDebugEnabled,
  debugWatcher,
  callerStack,
  getPollingOptions,
  addPollingFallback
};
