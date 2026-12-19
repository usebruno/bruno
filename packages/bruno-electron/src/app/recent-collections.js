const fs = require('node:fs/promises');
const path = require('node:path');
const recentCollections = require('../services/recent-collections');
const { isDirectory } = require('../utils/filesystem');
const { getHomePath } = require('../utils/home-path');
const { openCollection } = require('./collections');

// Where macOS and Linux mount external drives; a path under one of these is on a drive that can be disconnected.
const EXTERNAL_VOLUME_ROOT_PATTERNS = {
  darwin: /^\/Volumes\/[^/]+/,
  linux: /^\/run\/user\/\d+\/gvfs\/[^/]+/
};

// Linux folders that removable drives and network shares are mounted under.
const EXTERNAL_MOUNT_FOLDERS = {
  linux: ['/media', '/run/media', '/mnt']
};

// A folder is a collection when it holds one of these files.
const COLLECTION_CONFIG_FILES = ['opencollection.yml', 'bruno.json'];

// How long listing Recents waits for its folder checks before keeping the rows not checked yet.
const FOLDER_CHECK_TIME_LIMIT_MS = 2000;

let mainWindow = null;
// Folder checks run one at a time, across every read of Recents, so a network share that stops responding
// holds at most one of the main process's few libuv threads, which file access and sending requests also need.
let lastFolderCheck = Promise.resolve();
let isChangeNotificationQueued = false;

// Tells the window that Recents changed, at most once per tick.
const notifyRecentCollectionsChanged = () => {
  if (isChangeNotificationQueued) {
    return;
  }
  isChangeNotificationQueued = true;
  setImmediate(() => {
    isChangeNotificationQueued = false;
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('main:recent-collections-changed');
    }
  });
};

// Tells the window that Recents changed when a write reports a change.
const notifyIfChanged = (hasChanged) => {
  if (hasChanged) {
    notifyRecentCollectionsChanged();
  }
};

// Only opens the user starts are recorded, so each such open path calls this itself.
// Opens Bruno makes on its own are left out on purpose: restoring the last session, loading a workspace and the onboarding sample.
const recordRecentCollectionsOpened = (collections) => notifyIfChanged(recentCollections.recordOpened(collections));

// Removes the given folders from Recents.
const removeRecentCollections = (paths) => notifyIfChanged(recentCollections.remove(paths));

// Moves a Recents row along with a collection Bruno moved to another folder.
const updateRecentCollectionPath = (fromPath, toPath) => notifyIfChanged(recentCollections.updatePath(fromPath, toPath));

// Updates the name Recents shows after a collection is renamed.
const updateRecentCollectionName = (collectionPath, name) => notifyIfChanged(recentCollections.updateName(collectionPath, name));

// Records that a collection was removed from a workspace, leaving out one that was opened through a symlink.
const recordRecentCollectionRemoved = async (collectionPath, name) => {
  const collectionStats = await fs.lstat(collectionPath).catch(() => null);
  if (!collectionStats?.isSymbolicLink()) {
    notifyIfChanged(recentCollections.recordRemoved([{ path: collectionPath, name }]));
  }
};

// Whether a file system error means the path does not exist.
const isMissingPathError = (error) => ['ENOENT', 'ENOTDIR'].includes(error.code);

// Whether the nearest folder that still exists, walking up from this one, has anything in it.
const isNearestExistingFolderNonEmpty = async (folderPath) => {
  try {
    return (await fs.readdir(folderPath)).length > 0;
  } catch (error) {
    const parentPath = path.dirname(folderPath);
    return isMissingPathError(error) && parentPath !== folderPath && isNearestExistingFolderNonEmpty(parentPath);
  }
};

// Whether this folder, or a folder above it, is a symlink whose target is missing.
const isUnderBrokenSymlink = async (folderPath) => {
  try {
    return (await fs.lstat(folderPath)).isSymbolicLink() && !(await fs.stat(folderPath).catch(() => null));
  } catch (error) {
    const parentPath = path.dirname(folderPath);
    return isMissingPathError(error) && parentPath !== folderPath && isUnderBrokenSymlink(parentPath);
  }
};

// Whether a POSIX path is inside a folder.
const isInsideFolder = (filePath, folderPath) => filePath.startsWith(`${folderPath}${path.posix.sep}`);

// Whether a folder is on a different device than its parent, which makes it a mount point.
const isMountPoint = async (folderPath) => {
  const [folderStats, parentStats] = await Promise.all([fs.stat(folderPath), fs.stat(path.dirname(folderPath))]);
  return folderStats.dev !== parentStats.dev;
};

// Whether any folder from this one up to the mount folder is a mount point.
const hasMountPointBetween = async (mountFolder, folderPath) => {
  if (!isInsideFolder(folderPath, mountFolder)) {
    return false;
  }
  try {
    return (await isMountPoint(folderPath)) || hasMountPointBetween(mountFolder, path.dirname(folderPath));
  } catch (error) {
    return isMissingPathError(error) && hasMountPointBetween(mountFolder, path.dirname(folderPath));
  }
};

// The real path of a folder, resolving symlinks even when its last parts no longer exist.
const toRealPathAllowingMissing = async (folderPath) => {
  try {
    return await fs.realpath(folderPath);
  } catch (error) {
    const parentPath = path.dirname(folderPath);
    if (!isMissingPathError(error) || parentPath === folderPath) {
      throw error;
    }
    return path.posix.join(await toRealPathAllowingMissing(parentPath), path.basename(folderPath));
  }
};

// The real path of the home folder, or null when it cannot be read.
const getRealHomeFolder = async () => {
  try {
    return await fs.realpath(getHomePath());
  } catch {
    return null;
  }
};

// Whether the drive holding a collection is connected, so a folder missing from it is really gone.
const isVolumeReachable = async (collectionPath) => {
  try {
    if (await isUnderBrokenSymlink(path.dirname(collectionPath))) {
      return false;
    }
    if (process.platform === 'win32') {
      return (await fs.readdir(path.win32.parse(collectionPath).root)).length > 0;
    }
    const realPath = await toRealPathAllowingMissing(collectionPath);
    const volumeRoot = EXTERNAL_VOLUME_ROOT_PATTERNS[process.platform]?.exec(realPath)?.[0];
    if (volumeRoot) {
      return (await fs.readdir(volumeRoot)).length > 0;
    }
    const mountFolder = EXTERNAL_MOUNT_FOLDERS[process.platform]?.find((folderPath) => isInsideFolder(realPath, folderPath));
    if (mountFolder) {
      return await hasMountPointBetween(mountFolder, path.dirname(realPath));
    }
    const homeFolder = await getRealHomeFolder();
    return await isNearestExistingFolderNonEmpty(homeFolder && isInsideFolder(realPath, homeFolder) ? homeFolder : path.dirname(realPath));
  } catch {
    return false;
  }
};

// Whether a collection folder is missing the given config file.
const isConfigFileMissing = (collectionPath, fileName) =>
  fs.lstat(path.join(collectionPath, fileName)).then(() => false, isMissingPathError);

// Whether a collection folder was deleted or no longer holds a collection, on a drive that is connected.
const isCollectionGone = async (collectionPath) => {
  try {
    if (!(await fs.lstat(collectionPath)).isDirectory()) {
      return true;
    }
    const missing = await Promise.all(COLLECTION_CONFIG_FILES.map((fileName) => isConfigFileMissing(collectionPath, fileName)));
    return missing.every(Boolean);
  } catch (error) {
    return isMissingPathError(error) && isVolumeReachable(collectionPath);
  }
};

// Removes from Recents those of the given folders that are really gone.
const removeGoneRecentCollections = async (paths) => {
  const gone = await Promise.all(paths.map(isCollectionGone));
  removeRecentCollections(paths.filter((_collectionPath, index) => gone[index]));
};

// Whether a collection's folder was deleted, or replaced by a file, on a drive that is connected.
// A link whose target is missing is kept, as its target may be on a drive that is unplugged.
const isFolderDeleted = async (collectionPath) => {
  try {
    return !(await fs.stat(collectionPath)).isDirectory();
  } catch (error) {
    return isMissingPathError(error) && !(await isUnderBrokenSymlink(collectionPath)) && isVolumeReachable(collectionPath);
  }
};

// Whether a collection's folder was deleted, checked once every earlier check is done; a check whose turn comes
// after the deadline is skipped and counts as not deleted.
const isFolderDeletedInTurn = (collectionPath, deadline) => {
  const check = lastFolderCheck.then(() => Date.now() < deadline && isFolderDeleted(collectionPath));
  lastFolderCheck = check.then(() => {}, () => {});
  return check;
};

// Deletes the rows of collections whose folder was deleted, then returns the rest of Recents, newest first.
// A row whose folder isn't checked within the time limit is kept.
const removeDeletedAndListRecentCollections = async () => {
  const rows = recentCollections.list();
  const deadline = Date.now() + FOLDER_CHECK_TIME_LIMIT_MS;
  let timer;
  const timeLimit = new Promise((resolve) => {
    timer = setTimeout(() => resolve(false), FOLDER_CHECK_TIME_LIMIT_MS);
  });
  const deleted = await Promise.all(rows.map((row) => Promise.race([isFolderDeletedInTurn(row.path, deadline), timeLimit])))
    .finally(() => clearTimeout(timer));
  const deletedPaths = rows.filter((_row, index) => deleted[index]).map((row) => row.path);
  if (deletedPaths.length > 0) {
    // Removed without a change notice: the window is reading Recents now, and a notice would make it read them again.
    recentCollections.remove(deletedPaths);
  }
  return rows.filter((_row, index) => !deleted[index]);
};

// Opens a collection picked from the app menu's recent list, removing it from Recents when it is gone.
const openCollectionFromRecentMenu = async (win, watcher, collectionPath) => {
  const result = await openCollection(win, watcher, collectionPath);
  if (!result.opened) {
    await removeGoneRecentCollections([collectionPath]);
  } else if (isDirectory(collectionPath)) {
    recordRecentCollectionsOpened([{ path: collectionPath, name: result.name }]);
  }
};

// Gives this module the window to notify when Recents changes.
const setRecentCollectionsWindow = (browserWindow) => {
  mainWindow = browserWindow;
};

module.exports = {
  recordRecentCollectionsOpened,
  removeRecentCollections,
  removeGoneRecentCollections,
  removeDeletedAndListRecentCollections,
  updateRecentCollectionPath,
  updateRecentCollectionName,
  recordRecentCollectionRemoved,
  openCollectionFromRecentMenu,
  isVolumeReachable,
  setRecentCollectionsWindow
};
