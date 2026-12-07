const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { isValidDotEnvFilename } = require('./filesystem');

const COLLECTION_ROOT_FILES = ['opencollection.yml', 'bruno.json'];
// Never synced: local state, dependencies and version control. Compared without case, so a source cannot reach
// them through a case alias (such as .GIT/config) on a case-insensitive filesystem.
const IGNORED_SEGMENTS = new Set(['.git', 'node_modules']);
const IGNORED_FILES = new Set(['.env', '.ds_store']);
const ENVIRONMENTS_DIR = 'environments';

const hashContent = (buffer) => crypto.createHash('sha256').update(buffer).digest('hex');

const toPosix = (p) => p.split(path.sep).join('/');

const isIgnored = (relativePath) => {
  const segments = relativePath.toLowerCase().split('/');
  const basename = segments[segments.length - 1];
  // Dotenv files (.env, .env.production, ...) hold the user's own secrets.
  return segments.some((segment) => IGNORED_SEGMENTS.has(segment)) || IGNORED_FILES.has(basename) || isValidDotEnvFilename(basename);
};

// Environments are where users keep their own values: a sync only updates an environment the user left as the
// last sync wrote it, and never removes one. Environments the source adds are added.
// Without case: on a case-insensitive filesystem the folder may be spelled Environments on disk.
const isEnvironmentFile = (relativePath) => relativePath.toLowerCase().startsWith(`${ENVIRONMENTS_DIR}/`);

// A path that is a file in one place and the folder of another file in another: such a layout cannot be written.
const findFileFolderClash = (relativePaths, toKey = (p) => p) => {
  const files = new Set(relativePaths.map(toKey));
  for (const relativePath of relativePaths) {
    const segments = toKey(relativePath).split('/');
    for (let i = 1; i < segments.length; i++) {
      const folder = segments.slice(0, i).join('/');
      if (files.has(folder)) {
        return { file: folder, inside: relativePath };
      }
    }
  }
  return null;
};

// Walks a collection folder: collection-relative path -> absolute path, without what a sync never touches.
const listCollectionFiles = (collectionPath) => {
  const files = new Map();
  const walk = (dir) => {
    for (const dirent of fs.readdirSync(dir, { withFileTypes: true })) {
      const absolute = path.join(dir, dirent.name);
      const relativePath = toPosix(path.relative(collectionPath, absolute));
      if (isIgnored(relativePath) || dirent.isSymbolicLink()) {
        continue;
      }
      if (dirent.isDirectory()) {
        walk(absolute);
      } else if (dirent.isFile()) {
        files.set(relativePath, absolute);
      }
    }
  };
  walk(collectionPath);
  return files;
};

/**
 * Reads the files of a collection folder into a map of collection-relative path -> Buffer.
 */
const readCollectionFolder = (collectionPath) => {
  const files = new Map();
  for (const [relativePath, absolute] of listCollectionFiles(collectionPath)) {
    files.set(relativePath, fs.readFileSync(absolute));
  }
  return files;
};

/**
 * Lists the files of a collection folder as collection-relative path -> sha256.
 */
const hashCollectionFiles = (collectionPath) => {
  const hashes = new Map();
  for (const [relativePath, absolute] of listCollectionFiles(collectionPath)) {
    hashes.set(relativePath, hashContent(fs.readFileSync(absolute)));
  }
  return hashes;
};

/**
 * Plans a sync of a collection folder to the files of its source.
 *
 * @param {Map<string, string>} localHashes - the files of the collection folder now
 * @param {Map<string, Buffer>} remoteFiles - the files of the source
 * @param {Object<string, string>} syncedHashes - the files as the last sync wrote them; empty before the first sync
 * @returns {{added: string[], updated: Array<{path: string, locallyChanged: boolean}>,
 *   removed: Array<{path: string, locallyChanged: boolean}>, kept: string[]}}
 *   kept lists the environments the source changed but the user has their own version of, which the sync leaves alone.
 */
const planCollectionSync = (localHashes, remoteFiles, syncedHashes = {}) => {
  const plan = { added: [], updated: [], removed: [], kept: [], conflicts: [] };
  const locallyChanged = (relativePath) =>
    Object.prototype.hasOwnProperty.call(syncedHashes, relativePath) && syncedHashes[relativePath] !== localHashes.get(relativePath);

  for (const [relativePath, content] of remoteFiles) {
    if (!localHashes.has(relativePath)) {
      plan.added.push(relativePath);
    } else if (isEnvironmentFile(relativePath)) {
      if (localHashes.get(relativePath) !== hashContent(content)) {
        const untouched = Object.prototype.hasOwnProperty.call(syncedHashes, relativePath) && !locallyChanged(relativePath);
        if (untouched) {
          plan.updated.push({ path: relativePath, locallyChanged: false });
        } else {
          plan.kept.push(relativePath);
        }
      }
    } else if (localHashes.get(relativePath) !== hashContent(content)) {
      // A file no sync wrote is the user's own once the collection has synced before: flagged before it is replaced.
      // On a first sync every file is unknown, and the source's files must stay replaceable.
      const untracked = !Object.prototype.hasOwnProperty.call(syncedHashes, relativePath) && Object.keys(syncedHashes).length > 0;
      plan.updated.push({ path: relativePath, locallyChanged: untracked || locallyChanged(relativePath) });
    }
  }
  // Only files an earlier sync wrote are removed: files the user made are not the source's to remove.
  for (const relativePath of Object.keys(syncedHashes)) {
    if (!remoteFiles.has(relativePath) && localHashes.has(relativePath) && !isEnvironmentFile(relativePath)) {
      plan.removed.push({ path: relativePath, locallyChanged: locallyChanged(relativePath) });
    }
  }
  const byPath = (a, b) => (a.path || a).localeCompare(b.path || b);
  plan.added.sort(byPath);
  plan.updated.sort(byPath);
  plan.removed.sort(byPath);
  plan.kept.sort(byPath);
  return plan;
};

const isInside = (root, absolute) => {
  const relative = path.relative(root, absolute);
  return Boolean(relative) && relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
};

const lstatOrNull = (absolute) => {
  try {
    return fs.lstatSync(absolute);
  } catch {
    return null;
  }
};

// The absolute path of a collection file, refusing paths that leave the collection, also through a symlink: the
// file itself may not be a symlink, and its nearest existing folder must resolve to a folder inside the collection.
const resolveInside = (collectionPath, relativePath) => {
  const absolute = path.resolve(collectionPath, relativePath);
  if (!isInside(collectionPath, absolute)) {
    throw new Error(`Refusing to write outside the collection: ${relativePath}`);
  }
  if (lstatOrNull(absolute)?.isSymbolicLink()) {
    throw new Error(`Refusing to write through a symlink: ${relativePath}`);
  }
  let existing = path.dirname(absolute);
  while (!lstatOrNull(existing)) {
    existing = path.dirname(existing);
  }
  const realCollection = fs.realpathSync(collectionPath);
  const realExisting = fs.realpathSync(existing);
  if (realExisting !== realCollection && !isInside(realCollection, realExisting)) {
    throw new Error(`Refusing to write outside the collection: ${relativePath}`);
  }
  return absolute;
};

// The path of a file on disk relative to the collection, in the case the filesystem stores it, or null.
const actualRelativePath = (collectionPath, absolute) => {
  try {
    return toPosix(path.relative(fs.realpathSync.native(collectionPath), fs.realpathSync.native(absolute)));
  } catch {
    return null;
  }
};

// Every file under a folder on disk, collection-relative, symlinks and ignored files included.
const filesUnder = (collectionPath, dir) => {
  const found = [];
  for (const dirent of fs.readdirSync(dir, { withFileTypes: true })) {
    const absolute = path.join(dir, dirent.name);
    if (dirent.isDirectory()) {
      found.push(...filesUnder(collectionPath, absolute));
    } else {
      found.push(toPosix(path.relative(collectionPath, absolute)));
    }
  }
  return found;
};

/**
 * The source files under the names the collection's files have on disk: on a case-insensitive filesystem a source
 * file environments/New.yml is the file Environments/New.yml on disk, and is compared and written as that file.
 * The filesystem is asked, so names that are different files on a case-sensitive filesystem stay apart. Only files
 * an earlier sync wrote are matched this way: another spelling of the user's own file stays a conflict.
 */
const alignToDisk = (collectionPath, remoteFiles, localHashes, syncedHashes = {}) => {
  const aligned = new Map();
  for (const [relativePath, content] of remoteFiles) {
    let key = relativePath;
    if (!localHashes.has(relativePath)) {
      const onDisk = actualRelativePath(collectionPath, path.join(collectionPath, ...relativePath.split('/')));
      const syncedBefore = Object.prototype.hasOwnProperty.call(syncedHashes, onDisk);
      if (onDisk && onDisk !== relativePath && syncedBefore && localHashes.has(onDisk) && !remoteFiles.has(onDisk)) {
        key = onDisk;
      }
    }
    aligned.set(key, content);
  }
  return aligned;
};

/**
 * Finds the files of a plan the sync cannot add without losing files it may not remove: a file where the collection
 * has a folder with files the plan does not remove, a folder where the collection has a file the plan does not
 * remove, or another spelling of a file the plan does not remove on a case-insensitive filesystem. The disk is
 * asked rather than assuming how the filesystem compares names.
 * Moves those files from plan.added to plan.conflicts, and returns the plan.
 */
// Whether the filesystem of the collection ignores case in names: asked of the collection file, which always exists.
const ignoresCase = (collectionPath) => {
  const rootFile = COLLECTION_ROOT_FILES.find((file) => fs.existsSync(path.join(collectionPath, file)));
  return Boolean(rootFile) && fs.existsSync(path.join(collectionPath, rootFile.toUpperCase()));
};

const resolvePlanConflicts = (collectionPath, plan) => {
  const removed = new Set(plan.removed.map((file) => file.path));
  const isRemoved = (relativePath) => relativePath !== null && removed.has(relativePath);
  const conflicts = new Set();

  for (const relativePath of plan.added) {
    const segments = relativePath.split('/');
    for (let i = 1; i < segments.length; i++) {
      const ancestor = path.join(collectionPath, ...segments.slice(0, i));
      const stat = lstatOrNull(ancestor);
      if (stat && !stat.isDirectory() && !isRemoved(actualRelativePath(collectionPath, ancestor))) {
        conflicts.add(relativePath);
      }
    }
    const absolute = path.join(collectionPath, ...segments);
    const stat = lstatOrNull(absolute);
    if (!stat) {
      continue;
    }
    if (stat.isDirectory()) {
      if (!filesUnder(collectionPath, absolute).every((file) => isRemoved(actualRelativePath(collectionPath, path.join(collectionPath, file))))) {
        conflicts.add(relativePath);
      }
    } else if (!isRemoved(actualRelativePath(collectionPath, absolute))) {
      // Not a collection file the plan knows of: another spelling of one, or a symlink.
      conflicts.add(relativePath);
    }
  }

  // Source files that are one file on this filesystem (Users/List.yml and Users/list.yml where case is ignored):
  // the first one is written, the others left out.
  const toKey = ignoresCase(collectionPath) ? (p) => p.toLowerCase() : (p) => p;
  const claimed = new Set(plan.updated.map((file) => toKey(file.path)));
  for (const relativePath of plan.added) {
    if (conflicts.has(relativePath)) {
      continue;
    }
    if (claimed.has(toKey(relativePath))) {
      conflicts.add(relativePath);
    }
    claimed.add(toKey(relativePath));
  }

  // A file and a folder of another file that are one name on this filesystem (Assets and assets/icon.png where
  // case is ignored): the added one of the two is left out.
  const updated = plan.updated.map((file) => file.path);
  for (;;) {
    const clash = findFileFolderClash([...updated, ...plan.added.filter((p) => !conflicts.has(p))], toKey);
    if (!clash) {
      break;
    }
    const addedFile = plan.added.find((p) => !conflicts.has(p) && toKey(p) === clash.file);
    const leftOut = plan.added.includes(clash.inside) ? clash.inside : addedFile;
    if (!leftOut) {
      throw new Error(`The source has ${clash.file} both as a file and as the folder of ${clash.inside}`);
    }
    conflicts.add(leftOut);
  }

  plan.added = plan.added.filter((relativePath) => !conflicts.has(relativePath));
  plan.conflicts = [...conflicts].sort();
  return plan;
};

const sleepSync = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

// Removes an empty folder, retrying while Windows holds it briefly (file watcher, antivirus, indexing).
const removeEmptyDir = (dir) => {
  for (let attempt = 0; ; attempt++) {
    try {
      fs.rmdirSync(dir);
      return;
    } catch (error) {
      if (attempt >= 5 || !['EBUSY', 'EPERM', 'EACCES'].includes(error.code)) {
        throw error;
      }
      sleepSync(100 * (attempt + 1));
    }
  }
};

const removeEmptyParents = (collectionPath, absolute) => {
  let dir = path.dirname(absolute);
  while (dir !== collectionPath && dir.startsWith(collectionPath)) {
    if (fs.readdirSync(dir).length > 0) {
      return;
    }
    removeEmptyDir(dir);
    dir = path.dirname(dir);
  }
};

// Makes the folder of a file, replacing an empty folder at the file's own path.
const isEmptyTree = (dir) => fs.readdirSync(dir, { withFileTypes: true })
  .every((entry) => entry.isDirectory() && !entry.isSymbolicLink() && isEmptyTree(path.join(dir, entry.name)));

// Removes a folder that holds only empty folders; returns false, removing nothing, if it holds anything else.
const removeEmptyTree = (dir) => {
  if (!isEmptyTree(dir)) {
    return false;
  }
  fs.rmSync(dir, { recursive: true, maxRetries: 5, retryDelay: 100 });
  return true;
};

// Makes the folder of a file, replacing a folder at the file's own path that holds no files (empty subfolders only).
const prepareWrite = (collectionPath, absolute) => {
  fs.mkdirSync(path.dirname(absolute), { recursive: true });
  const stat = lstatOrNull(absolute);
  if (stat?.isDirectory() && !removeEmptyTree(absolute)) {
    throw new Error(`Refusing to replace a folder with files: ${toPosix(path.relative(collectionPath, absolute))}`);
  }
};

// The sha256 of the file at a path now, or undefined when there is no file (nothing, or a folder).
const currentHash = (absolute) => {
  const stat = lstatOrNull(absolute);
  return stat?.isFile() ? hashContent(fs.readFileSync(absolute)) : undefined;
};

// Whether a file can be written at a path now: no file in the way of one of its folders, and no folder with files
// at the path itself. Not so when a removal it depends on was left out.
const canWriteAt = (collectionPath, absolute) => {
  for (let dir = path.dirname(absolute); dir !== collectionPath && isInside(collectionPath, dir); dir = path.dirname(dir)) {
    const stat = lstatOrNull(dir);
    if (stat && !stat.isDirectory()) {
      return false;
    }
  }
  const stat = lstatOrNull(absolute);
  return !stat?.isDirectory() || isEmptyTree(absolute);
};

// Writes a file through a temporary sibling renamed over it, so the old file stays whole if the write fails.
const writeFileAtomic = (absolute, content) => {
  const tmp = path.join(path.dirname(absolute), `.${path.basename(absolute)}.${process.pid}.${Date.now()}.collection-sync-tmp`);
  try {
    fs.writeFileSync(tmp, content);
    fs.renameSync(tmp, absolute);
  } catch (error) {
    fs.rmSync(tmp, { force: true, maxRetries: 5, retryDelay: 100 });
    throw error;
  }
};

/**
 * Applies a plan of planCollectionSync (after resolvePlanConflicts) to the collection folder.
 * Removes first, so a file renamed in another case, or a file that becomes a folder, is written after its old
 * self is gone. Each file is compared with the plan just before it is changed: a file edited since the plan was made
 * is left alone and reported in skipped.
 *
 * @param {Map<string, string>} localHashes - the files of the collection folder the plan was made from
 * @param {Object<string, string>} syncedHashes - the files as the last sync wrote them
 * @returns {{syncedHashes: Object<string, string>, skipped: string[]}} syncedHashes: the files the source owns after
 *   the sync, to pass as syncedHashes next time: the files it wrote, the files that already were as the source has
 *   them, and the files an earlier sync wrote that this sync leaves alone.
 *   If a write fails part way, the error carries syncedHashes for what was done, so the next sync knows those files.
 */
const applyCollectionSync = (collectionPath, plan, remoteFiles, localHashes = new Map(), syncedHashes = {}) => {
  const writes = [...plan.added, ...plan.updated.map((file) => file.path)];
  // Every path is checked before the disk changes, so a refused path cannot leave a half-applied sync.
  const clash = findFileFolderClash(writes);
  if (clash) {
    throw new Error(`Refusing to write ${clash.file} both as a file and as the folder of ${clash.inside}`);
  }
  const removals = plan.removed.map(({ path: relativePath }) => [relativePath, resolveInside(collectionPath, relativePath)]);
  const targets = writes.map((relativePath) => [relativePath, resolveInside(collectionPath, relativePath)]);

  const removed = new Set();
  const skipped = [];
  // Where each written file is on disk: on a case-insensitive filesystem a file lands in an existing folder spelled
  // another way (users/a.yml in Users/), and the next check finds it under that spelling.
  const written = new Map();

  const ownership = () => {
    const conflicts = new Set([...(plan.conflicts || []), ...skipped]);
    const synced = {};
    for (const [relativePath, hash] of Object.entries(syncedHashes)) {
      if (!removed.has(relativePath) && localHashes.has(relativePath)) {
        synced[relativePath] = hash;
      }
    }
    for (const [relativePath, content] of remoteFiles) {
      const hash = hashContent(content);
      if (!conflicts.has(relativePath) && localHashes.get(relativePath) === hash) {
        synced[relativePath] = hash;
      }
    }
    for (const [relativePath, onDisk] of written) {
      synced[onDisk || relativePath] = hashContent(remoteFiles.get(relativePath));
    }
    return synced;
  };

  try {
    for (const [relativePath, absolute] of removals) {
      if (currentHash(absolute) !== localHashes.get(relativePath)) {
        skipped.push(relativePath);
        continue;
      }
      fs.rmSync(absolute, { force: true, maxRetries: 5, retryDelay: 100 });
      removed.add(relativePath);
      removeEmptyParents(collectionPath, absolute);
    }
    for (const [relativePath, absolute] of targets) {
      // A file that is about to replace a removed file (another spelling of it) was not on disk when planned either.
      if (currentHash(absolute) !== localHashes.get(relativePath) || !canWriteAt(collectionPath, absolute)) {
        skipped.push(relativePath);
        continue;
      }
      prepareWrite(collectionPath, absolute);
      writeFileAtomic(absolute, remoteFiles.get(relativePath));
      written.set(relativePath, actualRelativePath(collectionPath, absolute));
    }
  } catch (error) {
    error.syncedHashes = ownership();
    throw error;
  }
  return { syncedHashes: ownership(), skipped: skipped.sort() };
};

module.exports = {
  readCollectionFolder,
  hashCollectionFiles,
  planCollectionSync,
  resolvePlanConflicts,
  alignToDisk,
  applyCollectionSync,
  hashContent
};
