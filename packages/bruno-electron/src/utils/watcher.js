const { isWSLPath } = require('./filesystem');

// Remote filesystems (WSL, SMB shares, mapped network drives) are stat-polled rather than natively
// watched, and every poll is a round-trip per file — keep the interval slow.
const REMOTE_FS_POLLING_INTERVAL_MS = 2000;

// Watch failures a stat-polling watcher can recover from:
// - ENOSPC/EMFILE: the inotify watch limit was reached, see https://github.com/usebruno/bruno/issues/627
// - UNKNOWN: libuv 1.52 (Node >= 24.16, shipped in Electron >= 43) regressed fs.watch on SMB shares,
//   so the watcher errors out immediately instead of delivering events. See
//   https://github.com/usebruno/bruno/issues/10015 and https://github.com/electron/electron/issues/55645.
//   Drop UNKNOWN once the libuv fix ships and Electron is bumped past it.
const RECOVERABLE_WATCH_ERROR_CODES = ['ENOSPC', 'EMFILE', 'UNKNOWN'];

const isRecoverableWatchError = (error) => RECOVERABLE_WATCH_ERROR_CODES.includes(error?.code);

// chokidar ignores `interval` unless it is polling, so it is safe to always pass it.
const pollingOptions = (pathname, forcePolling = false) => ({
  usePolling: forcePolling || isWSLPath(pathname),
  interval: REMOTE_FS_POLLING_INTERVAL_MS
});

const describeWatchError = (error, watchPath) => {
  if (error?.code === 'UNKNOWN') {
    return `Native file watching failed for ${watchPath}, which usually means it is on a network drive (an SMB share or a mapped drive).`;
  }

  return `${error?.code}: System limit for number of file watchers reached for ${watchPath}! Raise it with "echo fs.inotify.max_user_watches=524288 | sudo tee -a /etc/sysctl.conf && sudo sysctl -p".`;
};

/**
 * Registers the `error` listener every chokidar watcher needs — chokidar emits on an EventEmitter,
 * so an unhandled `error` takes down the main process — and restarts the watcher with polling when
 * the failure is one that polling recovers from.
 *
 * @param {object} watcher              chokidar watcher to guard
 * @param {string} options.watchPath    path being watched, used for logging
 * @param {boolean} options.isPolling   true if this watcher already polls; retrying would loop
 * @param {Function} [options.restart]  re-creates the watcher with polling forced on
 */
const attachPollingFallback = (watcher, { watchPath, isPolling = false, restart }) => {
  // chokidar fires `error` once per path it fails to watch; only the first one should restart.
  let restarted = false;

  watcher.on('error', (error) => {
    if (restarted || isPolling || !restart || !isRecoverableWatchError(error)) {
      console.error(`An error occurred in the watcher for: ${watchPath}`, error);
      return;
    }

    restarted = true;
    watcher.close();
    console.error(`\n${describeWatchError(error, watchPath)}`, 'Trying again with polling, this will be slower!\n');
    restart();
  });
};

module.exports = {
  REMOTE_FS_POLLING_INTERVAL_MS,
  isRecoverableWatchError,
  pollingOptions,
  attachPollingFallback
};
