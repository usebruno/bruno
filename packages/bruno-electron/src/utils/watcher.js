const { isWSLPath } = require('./filesystem');

// Intervals used before this fix, kept as they were for WSL and local disks
const WSL_POLLING_INTERVAL_MS = 2000;
const DEFAULT_POLLING_INTERVAL_MS = 100;

const POLLING_MODE = Object.freeze({
  // Network drives: each stat is a network round-trip, so poll slowly
  REMOTE: Object.freeze({ name: 'remote', intervalMs: 2000, binaryIntervalMs: 2000 }),
  // Local disk out of native watch handles: same polling as before
  LOCAL: Object.freeze({ name: 'local', intervalMs: DEFAULT_POLLING_INTERVAL_MS })
});

// ENOSPC / EMFILE: native watch limit reached.
// UNKNOWN: native watching fails on Windows network drives since Electron 43 (libuv 1.52), see #10015.
const POLLING_FALLBACK_ERRORS = ['ENOSPC', 'EMFILE', 'UNKNOWN'];

const canFallbackToPolling = (error) => POLLING_FALLBACK_ERRORS.includes(error?.code);

const getFallbackMode = (error) => (error?.code === 'UNKNOWN' ? POLLING_MODE.REMOTE : POLLING_MODE.LOCAL);

/**
 * chokidar polling options. WSL paths always poll; others poll only when a POLLING_MODE is given.
 *
 * @param {string} watchPath
 * @param {object|null} [pollingMode]  POLLING_MODE to force polling; null watches natively
 */
const getPollingOptions = (watchPath, pollingMode = null) => {
  if (isWSLPath(watchPath)) {
    return { usePolling: true, interval: WSL_POLLING_INTERVAL_MS };
  }

  if (!pollingMode) {
    return { usePolling: false, interval: DEFAULT_POLLING_INTERVAL_MS };
  }

  const options = { usePolling: true, interval: pollingMode.intervalMs };
  if (pollingMode.binaryIntervalMs) {
    options.binaryInterval = pollingMode.binaryIntervalMs;
  }
  return options;
};

const logFallback = (error, watchPath, fallbackMode) => {
  if (error?.code === 'UNKNOWN') {
    console.error(
      `Native file watching failed for ${watchPath}. This usually happens on network drives.`,
      `Retrying with polling (${fallbackMode.name}, every ${fallbackMode.intervalMs} ms). This will be slower.`
    );
    return;
  }

  console.error(
    `\nCould not start watcher for ${watchPath}:`,
    'ENOSPC: System limit for number of file watchers reached!',
    'Trying again with polling, this will be slower!\n',
    'Update your system config to allow more concurrently watched files with:',
    '"echo fs.inotify.max_user_watches=524288 | sudo tee -a /etc/sysctl.conf && sudo sysctl -p"'
  );
};

/**
 * Adds the error listener every watcher needs (an unhandled `error` would crash the main process)
 * and restarts the watcher once with polling on a recoverable error.
 */
const addPollingFallback = (watcher, { watchPath, isPolling = false, restart }) => {
  let hasRestarted = false;

  watcher.on('error', (error) => {
    const canRestart = !hasRestarted && !isPolling && Boolean(restart) && canFallbackToPolling(error);

    if (!canRestart) {
      console.error(`An error occurred in the watcher for: ${watchPath}`, error);
      return;
    }

    // chokidar emits an error per failing path: restart only once
    hasRestarted = true;
    watcher.close();

    const fallbackMode = getFallbackMode(error);
    logFallback(error, watchPath, fallbackMode);

    restart(fallbackMode);
  });
};

module.exports = {
  POLLING_MODE,
  getPollingOptions,
  addPollingFallback
};
