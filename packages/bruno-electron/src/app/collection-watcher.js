const _ = require('lodash');
const fs = require('fs');
const path = require('path');
const chokidar = require('chokidar');
const {
  hasRequestExtension,
  isWSLPath,
  normalizeAndResolvePath,
  sizeInMB,
  getCollectionFormat
} = require('../utils/filesystem');
const {
  parseEnvironment,
  parseRequest,
  parseCollection,
  parseFolder
} = require('@usebruno/filestore');

const { uuid } = require('../utils/common');
const { parseValueByDataType } = require('@usebruno/common/utils');
const { getRequestUid } = require('../cache/requestUids');
const { decryptStringSafe } = require('../utils/encryption');
const { setBrunoConfig, getBrunoConfig } = require('../store/bruno-config');
const EnvironmentSecretsStore = require('../store/env-secrets');
const snapshotManager = require('../services/snapshot');
const { parseFileMeta, hydrateRequestWithUuid } = require('../utils/collection');
const { parseLargeRequestWithRedaction } = require('../utils/parse');
const { transformBrunoConfigAfterRead } = require('../utils/transformBrunoConfig');
const dotEnvWatcher = require('./dotenv-watcher');
const { checkpoint } = require('../utils/benchmark');
const parseQueue = require('../services/mount/parse-queue');
const { stageParsedToSearchIndex, removeFromSearchIndexPath } = require('../services/search-index/watcher-stage');
const { getPollingOptions, addPollingFallback, isWatcherDebugEnabled, debugWatcher, callerStack } = require('../utils/watcher');

const MAX_FILE_SIZE = 2.5 * 1024 * 1024;

// Debug only: the last event a watcher reported per path, to spot changes Bruno made that no watcher noticed
const debugSeenPaths = new Map();
const debugPathKey = (pathname) => path.resolve(pathname).toLowerCase();
const recordDebugEvent = (event, pathname) => debugSeenPaths.set(debugPathKey(pathname), { event, at: Date.now() });

// Debug only: log each path the watcher ignores, once
const debugIgnoredPaths = new Set();
const logIgnoredOnce = (watchPath, filepath, reason) => {
  const key = debugPathKey(filepath);
  if (debugIgnoredPaths.has(key)) return;
  debugIgnoredPaths.add(key);
  debugWatcher('ignored by watcher', { watchPath, filepath, reason });
};

const environmentSecretsStore = new EnvironmentSecretsStore();

// registered collections stage parsed data into the git-lite snapshot (no-op otherwise)
const fileIndexByCollection = new Map();
const stageToCache = (collectionPath, pathname, data) => {
  const version = stageParsedToSearchIndex(collectionPath, pathname, data);
  const index = fileIndexByCollection.get(collectionPath);
  if (!index) return;
  try {
    index.stageParsed(collectionPath, pathname, data, version);
  } catch (err) {
    console.error('[collection-watcher] cache stage failed for', pathname, err);
  }
};
const unstageFromCache = (collectionPath, pathname) => {
  removeFromSearchIndexPath(collectionPath, pathname);
  const index = fileIndexByCollection.get(collectionPath);
  if (!index) return;
  try {
    index.unstagePath(collectionPath, pathname);
  } catch (err) {
    console.error('[collection-watcher] cache unstage failed for', pathname, err);
  }
};

// while a collection loads, adds are coalesced into 'addBatch' messages: one renderer dispatch per file is O(n^2)
const TREE_UPDATE_BATCH_SIZE = 500;
const TREE_UPDATE_FLUSH_MS = 50;
const BATCHED_TREE_UPDATE_TYPES = new Set(['addFile', 'addDir']);
const treeUpdateBatches = new Map();

const flushTreeUpdates = (collectionUid) => {
  const batch = treeUpdateBatches.get(collectionUid);
  if (!batch) return;
  if (batch.events.length) {
    debugWatcher('flush batched UI updates', { collectionUid, count: batch.events.length, windowDestroyed: batch.win.isDestroyed() });
  }
  clearTimeout(batch.timer);
  batch.timer = null;
  if (!batch.events.length) return;
  const events = batch.events;
  batch.events = [];
  if (batch.win.isDestroyed()) return;
  batch.win.webContents.send('main:collection-tree-updated', 'addBatch', events);
};

const startTreeUpdateBatch = (win, collectionUid) => {
  debugWatcher('start batching UI updates (collection loading)', { collectionUid });
  flushTreeUpdates(collectionUid);
  treeUpdateBatches.set(collectionUid, { win, events: [], timer: null });
};

const endTreeUpdateBatch = (collectionUid) => {
  debugWatcher('stop batching UI updates (collection loaded)', { collectionUid });
  flushTreeUpdates(collectionUid);
  treeUpdateBatches.delete(collectionUid);
};

const discardTreeUpdateBatch = (collectionUid) => {
  debugWatcher('discard batched UI updates', { collectionUid, pending: treeUpdateBatches.get(collectionUid)?.events.length || 0 });
  clearTimeout(treeUpdateBatches.get(collectionUid)?.timer);
  treeUpdateBatches.delete(collectionUid);
};

const sendTreeUpdate = (win, type, payload) => {
  const collectionUid = payload.meta.collectionUid;
  const batch = treeUpdateBatches.get(collectionUid);
  debugWatcher('send to UI', type, payload?.meta?.pathname, batch ? '(batched while loading)' : '(immediate)');
  if (batch && batch.win === win && BATCHED_TREE_UPDATE_TYPES.has(type)) {
    // callers mutate and re-send the same payload object, so snapshot it like an immediate send would
    batch.events.push({ type, payload: structuredClone(payload) });
    if (batch.events.length >= TREE_UPDATE_BATCH_SIZE) {
      flushTreeUpdates(collectionUid);
    } else if (!batch.timer) {
      batch.timer = setTimeout(() => flushTreeUpdates(collectionUid), TREE_UPDATE_FLUSH_MS);
    }
    return;
  }
  flushTreeUpdates(collectionUid);
  win.webContents.send('main:collection-tree-updated', type, payload);
};

const isBrunoConfigFile = (pathname, collectionPath) => {
  const dirname = path.dirname(pathname);
  const basename = path.basename(pathname);

  return path.normalize(dirname) === path.normalize(collectionPath) && basename === 'bruno.json';
};

const isEnvironmentsFolder = (pathname, collectionPath) => {
  const dirname = path.dirname(pathname);
  const envDirectory = path.join(collectionPath, 'environments');

  return path.normalize(dirname) === path.normalize(envDirectory);
};

const isFolderRootFile = (pathname, collectionPath) => {
  const basename = path.basename(pathname);
  const format = getCollectionFormat(collectionPath);

  if (format === 'yml') {
    return basename === 'folder.yml';
  } else if (format === 'bru') {
    return basename === 'folder.bru';
  }

  return false;
};

const isCollectionRootFile = (pathname, collectionPath) => {
  const dirname = path.dirname(pathname);
  const basename = path.basename(pathname);

  // return if we are not at the root of the collection
  if (path.normalize(dirname) !== path.normalize(collectionPath)) {
    return false;
  }

  return basename === 'collection.bru' || basename === 'opencollection.yml';
};

const envHasSecrets = (environment = {}) => {
  const secrets = _.filter(environment.variables, (v) => v.secret);

  return secrets && secrets.length > 0;
};

const hydrateCollectionRootWithUuid = (collectionRoot) => {
  const params = _.get(collectionRoot, 'request.params', []);
  const headers = _.get(collectionRoot, 'request.headers', []);
  const requestVars = _.get(collectionRoot, 'request.vars.req', []);
  const responseVars = _.get(collectionRoot, 'request.vars.res', []);

  params.forEach((param) => (param.uid = uuid()));
  headers.forEach((header) => (header.uid = uuid()));
  requestVars.forEach((variable) => (variable.uid = uuid()));
  responseVars.forEach((variable) => (variable.uid = uuid()));

  return collectionRoot;
};

const addEnvironmentFile = async (win, pathname, collectionUid, collectionPath) => {
  try {
    const basename = path.basename(pathname);
    const file = {
      meta: {
        collectionUid,
        pathname,
        name: basename
      }
    };

    const format = getCollectionFormat(collectionPath);
    const content = fs.readFileSync(pathname, 'utf8');

    file.data = await parseEnvironment(content, { format });
    stageToCache(collectionPath, pathname, file.data);

    // Extract name by removing the extension
    const ext = path.extname(basename);
    file.data.name = basename.substring(0, basename.length - ext.length);
    file.data.uid = getRequestUid(pathname);

    _.each(_.get(file, 'data.variables', []), (variable) => (variable.uid = uuid()));

    // hydrate environment variables with secrets
    if (envHasSecrets(file.data)) {
      const envSecrets = environmentSecretsStore.getEnvSecrets(collectionPath, file.data);
      _.each(envSecrets, (secret) => {
        const variable = _.find(file.data.variables, (v) => v.name === secret.name && v.secret);
        if (variable && secret.value) {
          const decryptionResult = decryptStringSafe(secret.value);
          variable.value = parseValueByDataType(decryptionResult.value, variable.dataType);
        }
      });
    }

    sendTreeUpdate(win, 'addEnvironmentFile', file);
  } catch (err) {
    console.error('Error processing environment file: ', err);
  }
};

const changeEnvironmentFile = async (win, pathname, collectionUid, collectionPath) => {
  try {
    const basename = path.basename(pathname);
    const file = {
      meta: {
        collectionUid,
        pathname,
        name: basename
      }
    };

    const format = getCollectionFormat(collectionPath);
    const content = fs.readFileSync(pathname, 'utf8');

    file.data = await parseEnvironment(content, { format });
    stageToCache(collectionPath, pathname, file.data);

    // Extract name by removing the extension
    const ext = path.extname(basename);
    file.data.name = basename.substring(0, basename.length - ext.length);
    file.data.uid = getRequestUid(pathname);
    _.each(_.get(file, 'data.variables', []), (variable) => (variable.uid = uuid()));

    // hydrate environment variables with secrets
    if (envHasSecrets(file.data)) {
      const envSecrets = environmentSecretsStore.getEnvSecrets(collectionPath, file.data);
      _.each(envSecrets, (secret) => {
        const variable = _.find(file.data.variables, (v) => v.name === secret.name && v.secret);
        if (variable && secret.value) {
          const decryptionResult = decryptStringSafe(secret.value);
          variable.value = parseValueByDataType(decryptionResult.value, variable.dataType);
        }
      });
    }

    // we are reusing the addEnvironmentFile event itself
    // this is because the uid of the pathname remains the same
    // and the collection tree will be able to update the existing environment
    sendTreeUpdate(win, 'addEnvironmentFile', file);
  } catch (err) {
    console.error(err);
  }
};

const unlinkEnvironmentFile = async (win, pathname, collectionUid) => {
  try {
    const file = {
      meta: {
        collectionUid,
        pathname,
        name: path.basename(pathname)
      },
      data: {
        uid: getRequestUid(pathname),
        name: path.basename(pathname).substring(0, path.basename(pathname).length - 4)
      }
    };

    sendTreeUpdate(win, 'unlinkEnvironmentFile', file);
  } catch (err) {
    console.error(err);
  }
};

const add = async (win, pathname, collectionUid, collectionPath, useWorkerThread, watcher) => {
  console.log(`watcher add: ${pathname}`);

  if (isBrunoConfigFile(pathname, collectionPath)) {
    try {
      const content = fs.readFileSync(pathname, 'utf8');
      let brunoConfig = JSON.parse(content);
      stageToCache(collectionPath, pathname, brunoConfig);

      // Transform the config to add exists metadata for protobuf files and import paths
      brunoConfig = await transformBrunoConfigAfterRead(brunoConfig, collectionPath);

      setBrunoConfig(collectionUid, brunoConfig);

      const payload = {
        collectionUid,
        brunoConfig: brunoConfig
      };

      win.webContents.send('main:bruno-config-update', payload);
    } catch (err) {
      console.error(err);
    }
  }

  if (isEnvironmentsFolder(pathname, collectionPath)) {
    return addEnvironmentFile(win, pathname, collectionUid, collectionPath);
  }

  if (isCollectionRootFile(pathname, collectionPath)) {
    const format = getCollectionFormat(collectionPath);
    const file = {
      meta: {
        collectionUid,
        pathname,
        name: path.basename(pathname),
        collectionRoot: true
      }
    };

    try {
      const content = fs.readFileSync(pathname, 'utf8');
      const parsed = await parseCollection(content, { format });

      let collectionRoot, brunoConfig;
      if (format === 'yml') {
        collectionRoot = parsed.collectionRoot;
        brunoConfig = parsed.brunoConfig;
      } else {
        collectionRoot = parsed;
        brunoConfig = undefined;
      }

      file.data = collectionRoot;
      // cache the full parse result (collectionRoot + brunoConfig for yml)
      stageToCache(collectionPath, pathname, parsed);

      hydrateCollectionRootWithUuid(file.data);
      sendTreeUpdate(win, 'addFile', file);

      // in yml format, opencollection.yml also contains the bruno config
      if (format === 'yml') {
        // Transform the config to add exists metadata for protobuf files and import paths
        brunoConfig = await transformBrunoConfigAfterRead(brunoConfig, collectionPath);

        setBrunoConfig(collectionUid, brunoConfig);

        const payload = {
          collectionUid,
          brunoConfig: brunoConfig
        };

        win.webContents.send('main:bruno-config-update', payload);
      }
    } catch (err) {
      console.error(err);
    }

    return;
  }

  if (isFolderRootFile(pathname, collectionPath)) {
    const file = {
      meta: {
        collectionUid,
        pathname,
        name: path.basename(pathname),
        folderRoot: true
      }
    };

    try {
      const format = getCollectionFormat(collectionPath);
      const content = fs.readFileSync(pathname, 'utf8');
      file.data = await parseFolder(content, { format });
      stageToCache(collectionPath, pathname, file.data);

      hydrateCollectionRootWithUuid(file.data);
      sendTreeUpdate(win, 'addFile', file);
      return;
    } catch (err) {
      console.error(err);
      return;
    }
  }

  const format = getCollectionFormat(collectionPath);
  if (hasRequestExtension(pathname, format)) {
    watcher.addFileToProcessing(collectionUid, pathname);

    const file = {
      meta: {
        collectionUid,
        pathname,
        name: path.basename(pathname)
      }
    };

    const fileStats = fs.statSync(pathname);
    const content = fs.readFileSync(pathname, 'utf8');

    // If worker thread is not used, we can directly parse the file
    if (!useWorkerThread) {
      try {
        file.data = await parseRequest(content, { format });
        stageToCache(collectionPath, pathname, file.data);
        file.partial = false;
        file.loading = false;
        file.size = sizeInMB(fileStats?.size);
        file.data.raw = content;
        hydrateRequestWithUuid(file.data, pathname);
        sendTreeUpdate(win, 'addFile', file);
      } catch (error) {
        file.data = {
          name: path.basename(pathname),
          type: 'http-request'
        };
        file.error = {
          message: error?.message
        };
        stageParsedToSearchIndex(collectionPath, pathname, file.data, error);
        file.partial = true;
        file.loading = false;
        file.size = sizeInMB(fileStats?.size);
        file.data.raw = content;
        hydrateRequestWithUuid(file.data, pathname);
        sendTreeUpdate(win, 'addFile', file);
      } finally {
        watcher.markFileAsProcessed(win, collectionUid, pathname);
      }
      return;
    }

    try {
      // we need to send a partial file info to the UI
      // so that the UI can display the file in the collection tree
      file.data = {
        name: path.basename(pathname),
        type: 'http-request'
      };

      const metaJson = parseFileMeta(content, format);
      file.data = metaJson;
      file.partial = true;
      file.loading = false;
      file.size = sizeInMB(fileStats?.size);
      hydrateRequestWithUuid(file.data, pathname);
      sendTreeUpdate(win, 'addFile', file);

      if (fileStats.size < MAX_FILE_SIZE) {
        // This is to update the loading indicator in the UI
        file.data = metaJson;
        file.partial = false;
        file.loading = true;
        hydrateRequestWithUuid(file.data, pathname);
        sendTreeUpdate(win, 'addFile', file);

        // This is to update the file info in the UI
        const parsed = await parseQueue.parseFile(
          { collectionPath, relativePath: path.relative(collectionPath, pathname), format, type: 'request' },
          { prioritize: watcher.prioritizedPathnames[collectionUid] === pathname }
        );
        if (parsed.error) throw new Error(parsed.error.message);
        file.data = parsed.data;
        stageToCache(collectionPath, pathname, file.data);
        file.partial = false;
        file.loading = false;
        file.data.raw = content;
        hydrateRequestWithUuid(file.data, pathname);
        sendTreeUpdate(win, 'addFile', file);
      }
    } catch (error) {
      file.data = {
        name: path.basename(pathname),
        type: 'http-request'
      };
      file.error = {
        message: error?.message
      };
      stageParsedToSearchIndex(collectionPath, pathname, file.data, error);
      file.partial = true;
      file.loading = false;
      file.size = sizeInMB(fileStats?.size);
      file.data.raw = content;
      hydrateRequestWithUuid(file.data, pathname);
      sendTreeUpdate(win, 'addFile', file);
    } finally {
      watcher.markFileAsProcessed(win, collectionUid, pathname);
    }
  }
};

const addDirectory = async (win, pathname, collectionUid, collectionPath) => {
  const envDirectory = path.join(collectionPath, 'environments');

  if (path.normalize(pathname) === path.normalize(envDirectory)) {
    return;
  }

  let name = path.basename(pathname);
  let seq;

  const format = getCollectionFormat(collectionPath);
  const folderFilePath = path.join(pathname, `folder.${format}`);

  try {
    if (fs.existsSync(folderFilePath)) {
      const folderFileContent = fs.readFileSync(folderFilePath, 'utf8');
      const folderData = await parseFolder(folderFileContent, { format });
      name = folderData?.meta?.name || name;
      seq = folderData?.meta?.seq;
    }
  } catch (error) {
    console.error(`Error occured while parsing folder.${format} file`);
    console.error(error);
  }

  const directory = {
    meta: {
      collectionUid,
      pathname,
      name,
      seq,
      uid: getRequestUid(pathname)
    }
  };

  sendTreeUpdate(win, 'addDir', directory);
};

const change = async (win, pathname, collectionUid, collectionPath) => {
  if (isBrunoConfigFile(pathname, collectionPath)) {
    try {
      const content = fs.readFileSync(pathname, 'utf8');
      let brunoConfig = JSON.parse(content);
      stageToCache(collectionPath, pathname, brunoConfig);

      // Transform the config to add file existence checks for protobuf files and import paths
      brunoConfig = await transformBrunoConfigAfterRead(brunoConfig, collectionPath);

      setBrunoConfig(collectionUid, brunoConfig);

      const payload = {
        collectionUid,
        brunoConfig: brunoConfig
      };

      win.webContents.send('main:bruno-config-update', payload);
    } catch (err) {
      console.error(err);
    }

    return;
  }

  if (isEnvironmentsFolder(pathname, collectionPath)) {
    return changeEnvironmentFile(win, pathname, collectionUid, collectionPath);
  }

  if (isCollectionRootFile(pathname, collectionPath)) {
    const file = {
      meta: {
        collectionUid,
        pathname,
        name: path.basename(pathname),
        collectionRoot: true
      }
    };

    try {
      const content = fs.readFileSync(pathname, 'utf8');
      const format = getCollectionFormat(collectionPath);
      const parsed = await parseCollection(content, { format });

      let collectionRoot, brunoConfig;
      if (format === 'yml') {
        collectionRoot = parsed.collectionRoot;
        brunoConfig = parsed.brunoConfig;
      } else {
        collectionRoot = parsed;
        brunoConfig = undefined;
      }

      file.data = collectionRoot;
      // cache the full parse result (collectionRoot + brunoConfig for yml)
      stageToCache(collectionPath, pathname, parsed);

      hydrateCollectionRootWithUuid(file.data);
      sendTreeUpdate(win, 'change', file);

      // in yml format, opencollection.yml also contains the bruno config
      if (format === 'yml') {
        // Transform the config to add exists metadata for protobuf files and import paths
        brunoConfig = await transformBrunoConfigAfterRead(brunoConfig, collectionPath);

        setBrunoConfig(collectionUid, brunoConfig);

        const payload = {
          collectionUid,
          brunoConfig: brunoConfig
        };

        win.webContents.send('main:bruno-config-update', payload);
      }
    } catch (err) {
      console.error(err);
    }

    return;
  }

  if (isFolderRootFile(pathname, collectionPath)) {
    const file = {
      meta: {
        collectionUid,
        pathname,
        name: path.basename(pathname),
        folderRoot: true
      }
    };

    try {
      const format = getCollectionFormat(collectionPath);
      const content = fs.readFileSync(pathname, 'utf8');
      file.data = await parseFolder(content, { format });
      stageToCache(collectionPath, pathname, file.data);

      hydrateCollectionRootWithUuid(file.data);
      sendTreeUpdate(win, 'change', file);
      return;
    } catch (err) {
      console.error(err);
      return;
    }
  }

  const format = getCollectionFormat(collectionPath);
  if (hasRequestExtension(pathname, format)) {
    const file = {
      meta: {
        collectionUid,
        pathname,
        name: path.basename(pathname)
      }
    };

    let content;
    let fileStats;
    try {
      content = fs.readFileSync(pathname, 'utf8');
      fileStats = fs.statSync(pathname);

      if (fileStats.size >= MAX_FILE_SIZE && format === 'bru') {
        // redacted parse — do not write the redacted data through to the cache
        file.data = await parseLargeRequestWithRedaction(content, 'bru');
      } else {
        file.data = await parseRequest(content, { format });
        stageToCache(collectionPath, pathname, file.data);
      }

      file.data.raw = content;
      file.size = sizeInMB(fileStats?.size);
      hydrateRequestWithUuid(file.data, pathname);
      sendTreeUpdate(win, 'change', file);
    } catch (err) {
      file.data = {
        name: path.basename(pathname),
        type: 'http-request'
      };
      file.error = {
        message: err?.message
      };
      file.partial = true;
      file.loading = false;
      file.size = sizeInMB(fileStats?.size ?? 0);
      file.data.raw = content ?? '';
      hydrateRequestWithUuid(file.data, pathname);
      sendTreeUpdate(win, 'change', file);
    }
  }
};

const unlink = (win, pathname, collectionUid, collectionPath) => {
  try {
    if (!fs.existsSync(collectionPath)) {
      return;
    }
    console.log(`watcher unlink: ${pathname}`);
    // drop the file from the snapshot regardless of type (request/env/config/folder root)
    unstageFromCache(collectionPath, pathname);

    if (isEnvironmentsFolder(pathname, collectionPath)) {
      return unlinkEnvironmentFile(win, pathname, collectionUid);
    }

    let format;
    try {
      format = getCollectionFormat(collectionPath);
    } catch (error) {
      console.error(`Error getting collection format for: ${collectionPath}`, error);
      return;
    }
    if (hasRequestExtension(pathname, format)) {
      const basename = path.basename(pathname);
      const dirname = path.dirname(pathname);

      if (basename === 'opencollection.yml' && path.normalize(dirname) === path.normalize(collectionPath)) {
        return;
      }

      const file = {
        meta: {
          collectionUid,
          pathname,
          name: basename
        }
      };
      sendTreeUpdate(win, 'unlink', file);
    }
  } catch (err) {
    console.error(`Error processing unlink event for: ${pathname}`, err);
  }
};

const unlinkDir = async (win, pathname, collectionUid, collectionPath) => {
  try {
    if (!fs.existsSync(collectionPath)) {
      return;
    }
    const envDirectory = path.join(collectionPath, 'environments');

    if (path.normalize(pathname) === path.normalize(envDirectory)) {
      return;
    }

    let format;
    try {
      format = getCollectionFormat(collectionPath);
    } catch (error) {
      console.error(`Error getting collection format for: ${collectionPath}`, error);
      return;
    }
    const folderFilePath = path.join(pathname, `folder.${format}`);

    let name = path.basename(pathname);

    if (fs.existsSync(folderFilePath)) {
      const folderFileContent = fs.readFileSync(folderFilePath, 'utf8');
      const folderData = await parseFolder(folderFileContent, { format });
      name = folderData?.meta?.name || name;
    }

    const directory = {
      meta: {
        collectionUid,
        pathname,
        name
      }
    };
    sendTreeUpdate(win, 'unlinkDir', directory);
  } catch (err) {
    console.error(`Error processing unlinkDir event for: ${pathname}`, err);
  }
};

const onWatcherSetupComplete = (win, watchPath, collectionUid, watcher, workspacePathname = null) => {
  debugWatcher('watcher setup complete (ready)', { watchPath, collectionUid });
  // Mark discovery as complete
  watcher.completeCollectionDiscovery(win, collectionUid);
  checkpoint('watcher-initial-scan-complete', { collectionPathname: watchPath, workspacePathname });

  const collectionSnapshotState = snapshotManager.getCollection(watchPath, workspacePathname);

  // Always send at least the pathname (even when there's no snapshot entry) so the
  // renderer can fall back to the collection's configured default environment.
  // hasSnapshotEntry lets the renderer apply the default only on the first open/import
  // (no entry yet); once the user has made any environment choice an entry exists.
  const hydratePayload = collectionSnapshotState
    ? {
        pathname: watchPath,
        workspacePathname: workspacePathname || '',
        environmentPath: collectionSnapshotState?.environment?.collection || '',
        selectedEnvironment: collectionSnapshotState?.selectedEnvironment || '',
        hasSnapshotEntry: true
      }
    : {
        pathname: watchPath,
        workspacePathname: workspacePathname || '',
        hasSnapshotEntry: false
      };

  flushTreeUpdates(collectionUid);
  win.webContents.send('main:hydrate-app-with-ui-state-snapshot', hydratePayload);
};

class CollectionWatcher {
  constructor() {
    this.watchers = {};
    this.loadingStates = {};
    this.prioritizedPathnames = {};
    this.tempDirectoryMap = {};
  }

  // Initialize loading state tracking for a collection
  initializeLoadingState(collectionUid) {
    if (!this.loadingStates[collectionUid]) {
      this.loadingStates[collectionUid] = {
        isDiscovering: false, // Initial discovery phase
        isProcessing: false, // Processing discovered files
        pendingFiles: new Set() // Files that need processing
      };
    }
  }

  startCollectionDiscovery(win, collectionUid) {
    debugWatcher('collection discovery started', { collectionUid });
    this.initializeLoadingState(collectionUid);
    const state = this.loadingStates[collectionUid];

    state.isDiscovering = true;
    state.pendingFiles.clear();
    startTreeUpdateBatch(win, collectionUid);

    win.webContents.send('main:collection-loading-state-updated', {
      collectionUid,
      isLoading: true
    });
  }

  addFileToProcessing(collectionUid, filepath) {
    this.initializeLoadingState(collectionUid);
    const state = this.loadingStates[collectionUid];
    state.pendingFiles.add(filepath);
  }

  markFileAsProcessed(win, collectionUid, filepath) {
    debugWatcher('file processed', { collectionUid, filepath, pendingBefore: this.loadingStates[collectionUid]?.pendingFiles?.size });
    if (!this.loadingStates[collectionUid]) return;

    const state = this.loadingStates[collectionUid];
    state.pendingFiles.delete(filepath);

    // If discovery is complete and no pending files, mark as not loading
    if (!state.isDiscovering && state.pendingFiles.size === 0 && state.isProcessing) {
      state.isProcessing = false;
      endTreeUpdateBatch(collectionUid);
      win.webContents.send('main:collection-loading-state-updated', {
        collectionUid,
        isLoading: false
      });
    }
  }

  completeCollectionDiscovery(win, collectionUid) {
    if (!this.loadingStates[collectionUid]) return;

    const state = this.loadingStates[collectionUid];
    state.isDiscovering = false;

    // If there are pending files, start processing phase
    if (state.pendingFiles.size > 0) {
      state.isProcessing = true;
    } else {
      // No pending files, collection is fully loaded
      endTreeUpdateBatch(collectionUid);
      win.webContents.send('main:collection-loading-state-updated', {
        collectionUid,
        isLoading: false
      });
    }
  }

  cleanupLoadingState(collectionUid) {
    debugWatcher('cleanup loading state', { collectionUid });
    discardTreeUpdateBatch(collectionUid);
    delete this.loadingStates[collectionUid];
    delete this.prioritizedPathnames[collectionUid];
  }

  addWatcher(win, watchPath, collectionUid, brunoConfig, pollingMode = null, useWorkerThread, options = {}) {
    const existingWatcher = this.watchers[watchPath];
    debugWatcher('addWatcher called', {
      watchPath,
      pollingMode: pollingMode?.name || null,
      replacingExisting: Boolean(existingWatcher),
      caller: isWatcherDebugEnabled() ? callerStack() : undefined
    });
    if (existingWatcher) {
      existingWatcher.close();
    }

    // v2 already loaded the tree from cache; skip startup scan and stage live edits
    const { ignoreInitial = false, fileIndex = null, workspacePathname = null, prioritizedPathname = null } = options;
    this.prioritizedPathnames[collectionUid] = prioritizedPathname;
    if (fileIndex) {
      fileIndexByCollection.set(watchPath, fileIndex);
    }

    this.initializeLoadingState(collectionUid);

    this.startCollectionDiscovery(win, collectionUid);

    if (brunoConfig) {
      setBrunoConfig(collectionUid, brunoConfig);
    }

    // Always ignore node_modules and .git, regardless of user config
    // This prevents infinite loops with symlinked directories (e.g., npm workspaces)
    // Keep in sync with `ALWAYS_IGNORED` in bruno-app's useCollectionsSearch hook.
    const defaultIgnores = ['node_modules', '.git'];

    const pollingOptions = getPollingOptions(watchPath, pollingMode);

    debugWatcher('start collection watcher', {
      watchPath,
      collectionUid,
      pollingMode: pollingMode?.name || null,
      ignoreInitial,
      ...pollingOptions
    });

    const watcher = chokidar.watch(watchPath, {
      ignoreInitial,
      ...pollingOptions,
      ignored: (filepath) => {
        const normalizedPath = normalizeAndResolvePath(filepath);
        const relativePath = path.relative(watchPath, normalizedPath);
        const basename = path.basename(filepath);

        // Ignore .env files - handled by dotenv-watcher
        if (basename === '.env' || basename.startsWith('.env.')) {
          return true;
        }

        const debug = isWatcherDebugEnabled();

        // Check if any path segment matches a default ignore pattern (handles symlinks)
        const pathSegments = relativePath.split(path.sep);
        if (pathSegments.some((segment) => defaultIgnores.includes(segment))) {
          return true;
        }

        if (debug && relativePath.startsWith('..')) {
          logIgnoredOnce(watchPath, filepath, `outside the collection (relative path ${relativePath})`);
        }

        // mocks/ at the collection root holds mock-server data; a nested folder
        // that happens to be named "mocks" elsewhere in the collection stays watched
        if (pathSegments[0] === 'mocks') {
          if (debug) logIgnoredOnce(watchPath, filepath, 'mocks/ folder');
          return true;
        }

        // node_modules / .git are already covered by the path-segment check above
        const userIgnores = getBrunoConfig(collectionUid)?.ignore || [];
        const normalizedRelativePath = relativePath.split(path.sep).join('/');

        return userIgnores.some((ignorePattern) => {
          const normalizedIgnorePattern = ignorePattern.replace(/\\/g, '/');
          if (!normalizedIgnorePattern) {
            return false;
          }
          return normalizedRelativePath === normalizedIgnorePattern || normalizedRelativePath.startsWith(`${normalizedIgnorePattern}/`);
        });
      },
      persistent: true,
      ignorePermissionErrors: true,
      awaitWriteFinish: {
        stabilityThreshold: 80,
        pollInterval: 10
      },
      depth: 20,
      disableGlobbing: true
    });

    watcher
      .on('ready', () => onWatcherSetupComplete(win, watchPath, collectionUid, this, workspacePathname))
      .on('add', (pathname) => add(win, pathname, collectionUid, watchPath, useWorkerThread, this))
      .on('addDir', (pathname) => addDirectory(win, pathname, collectionUid, watchPath))
      .on('change', (pathname) => change(win, pathname, collectionUid, watchPath))
      .on('unlink', (pathname) => unlink(win, pathname, collectionUid, watchPath))
      .on('unlinkDir', (pathname) => unlinkDir(win, pathname, collectionUid, watchPath));

    if (isWatcherDebugEnabled()) {
      const startedAt = Date.now();
      watcher
        .on('all', (event, pathname) => {
          recordDebugEvent(event, pathname);
          debugWatcher('event', event, pathname);
        })
        .on('raw', (event, rawPath, details) => debugWatcher('raw', event, rawPath, details?.watchedPath))
        .on('ready', () => {
          const watched = watcher.getWatched();
          const dirs = Object.keys(watched).length;
          const entries = Object.values(watched).reduce((count, names) => count + names.length, 0);
          debugWatcher('ready', { watchPath, usePolling: pollingOptions.usePolling, ms: Date.now() - startedAt, dirs, entries });
        });

      // Every 30s: is this watcher still open, still the registered one, and how much is it watching?
      const heartbeat = setInterval(() => {
        const watched = watcher.getWatched();
        debugWatcher('heartbeat', {
          watchPath,
          closed: Boolean(watcher.closed),
          registered: this.watchers[watchPath] === watcher,
          usePolling: pollingOptions.usePolling,
          dirs: Object.keys(watched).length,
          entries: Object.values(watched).reduce((count, names) => count + names.length, 0)
        });
        if (watcher.closed) {
          clearInterval(heartbeat);
        }
      }, 30000);
      heartbeat.unref?.();
    }

    addPollingFallback(watcher, {
      watchPath,
      isPolling: pollingOptions.usePolling,
      // A rebuild always scans the collection again, even on the cache path (ignoreInitial: true): files changed
      // while no watcher was running would otherwise stay stale. Re-added files update the existing tree items.
      restart: (fallbackMode) => this.addWatcher(win, watchPath, collectionUid, brunoConfig, fallbackMode, useWorkerThread, { ...options, ignoreInitial: false })
    });

    this.watchers[watchPath] = watcher;

    dotEnvWatcher.addCollectionWatcher(win, watchPath, collectionUid);
  }

  // The collection watcher whose folder contains pathname (the most specific one, if folders are nested)
  _findWatchPathFor(pathname) {
    let best = null;
    for (const watchPath of Object.keys(this.watchers)) {
      if (!this.watchers[watchPath]) continue;
      const relative = path.relative(watchPath, pathname);
      const isInside = relative && !relative.startsWith('..') && !path.isAbsolute(relative);
      if (isInside && (!best || watchPath.length > best.length)) {
        best = watchPath;
      }
    }
    return best;
  }

  /**
   * Bruno has just created this file or folder itself: report it to its collection watcher now, instead of
   * waiting for the watcher to notice it.
   *
   * On a network drive the polling fallback only re-lists a folder when the folder's timestamp changes, and
   * Windows can keep serving a stale timestamp for over a minute, so new requests would not show up for that
   * long. chokidar skips paths it already watches, so a path that is reported here is not reported again when
   * the poller (or native watching) catches up later, and one that was already reported is not reported twice.
   */
  notifyPathAdded(pathname) {
    if (!pathname) return;

    const watchPath = this._findWatchPathFor(pathname);
    const watcher = watchPath ? this.watchers[watchPath] : null;
    if (!watcher || watcher.closed) {
      debugWatcher('notify: no open watcher for path created by Bruno', { pathname, watchPath });
      return;
    }

    let stats;
    try {
      stats = fs.statSync(pathname);
    } catch (err) {
      debugWatcher('notify: path created by Bruno is not on disk', { pathname, code: err.code });
      return;
    }

    debugWatcher('notify: path created by Bruno', { pathname, watchPath, isDirectory: stats.isDirectory() });

    // Paths added after start count as initial adds in chokidar, so they are only reported when the watcher
    // reports its initial files (ignoreInitial: false). Otherwise chokidar starts tracking the path silently,
    // and the event is raised here once, through the watcher's own listeners.
    const reportedByChokidar = !watcher.options?.ignoreInitial;
    watcher.add(pathname);
    if (!reportedByChokidar) {
      watcher.emit(stats.isDirectory() ? 'addDir' : 'add', pathname, stats);
    }
  }

  // Debug only: after Bruno itself creates, deletes or moves a file, check that a watcher reported it
  expectWatcherEvent(pathname, action) {
    if (!isWatcherDebugEnabled() || !pathname) return;

    const requestedAt = Date.now();
    const key = debugPathKey(pathname);
    const check = (afterMs) => {
      const timer = setTimeout(() => {
        const seen = debugSeenPaths.get(key);
        const reported = Boolean(seen && seen.at >= requestedAt);
        const watchPath = Object.keys(this.watchers).find((p) => this.watchers[p] && key.startsWith(debugPathKey(p) + path.sep));
        const watcher = watchPath ? this.watchers[watchPath] : null;

        let inParentListing;
        try {
          inParentListing = fs.readdirSync(path.dirname(pathname)).includes(path.basename(pathname));
        } catch (err) {
          inParentListing = `readdir failed: ${err.code}`;
        }

        debugWatcher(reported ? 'check OK: watcher reported it' : 'check MISSING: no watcher event yet', {
          action,
          pathname,
          afterMs,
          existsOnDisk: fs.existsSync(pathname),
          inParentListing,
          watcherEvent: reported ? `${seen.event} after ${seen.at - requestedAt}ms` : 'none',
          watchPath: watchPath || 'no watcher covers this path',
          watcherClosed: watcher ? Boolean(watcher.closed) : null,
          usePolling: watcher ? Boolean(watcher.options?.usePolling) : null
        });
      }, afterMs);
      timer.unref?.();
    };
    check(5000);
    check(15000);
  }

  hasWatcher(watchPath) {
    return this.watchers[watchPath];
  }

  getWatchedPaths() {
    return Object.keys(this.watchers).filter((watchPath) => this.watchers[watchPath]);
  }

  removeWatcher(watchPath, win, collectionUid) {
    const existingWatcher = this.watchers[watchPath];
    debugWatcher('removeWatcher called', {
      watchPath,
      hadWatcher: Boolean(existingWatcher),
      caller: isWatcherDebugEnabled() ? callerStack() : undefined
    });
    if (existingWatcher) {
      existingWatcher.close();
    }
    this.watchers[watchPath] = null;

    fileIndexByCollection.delete(watchPath);

    dotEnvWatcher.removeCollectionWatcher(watchPath);

    const tempDirectoryPath = this.tempDirectoryMap[watchPath];
    if (tempDirectoryPath && this.watchers[tempDirectoryPath]) {
      this.watchers[tempDirectoryPath].close();
      delete this.watchers[tempDirectoryPath];
      delete this.tempDirectoryMap[watchPath];
    }

    if (collectionUid) {
      this.cleanupLoadingState(collectionUid);
    }
  }

  getWatcherByItemPath(itemPath) {
    const paths = Object.keys(this.watchers);

    const watcherPath = paths?.find((collectionPath) => {
      const absCollectionPath = path.resolve(collectionPath);
      const absItemPath = path.resolve(itemPath);

      return absItemPath.startsWith(absCollectionPath);
    });

    return watcherPath ? this.watchers[watcherPath] : null;
  }

  unlinkItemPathInWatcher(itemPath) {
    const watcher = this.getWatcherByItemPath(itemPath);
    if (watcher) {
      watcher.unwatch(itemPath);
    }
  }

  addItemPathInWatcher(itemPath) {
    const watcher = this.getWatcherByItemPath(itemPath);
    if (watcher && !watcher?.has?.(itemPath)) {
      watcher?.add?.(itemPath);
    }
  }

  // Helper function to get collection path from temp directory metadata
  getCollectionPathFromTempDirectory(tempDirectoryPath) {
    const metadataPath = path.join(tempDirectoryPath, 'metadata.json');
    try {
      const metadataContent = fs.readFileSync(metadataPath, 'utf8');
      const metadata = JSON.parse(metadataContent);
      return metadata.collectionPath;
    } catch (error) {
      console.error(`Error reading metadata from temp directory ${tempDirectoryPath}:`, error);
      return null;
    }
  }

  // Add watcher for transient directory
  // The tempDirectoryPath is stored in this.tempDirectoryMap[collectionPath] so removeWatcher can clean it up
  addTempDirectoryWatcher(win, tempDirectoryPath, collectionUid, collectionPath) {
    if (this.watchers[tempDirectoryPath]) {
      this.watchers[tempDirectoryPath].close();
    }

    // Store the mapping from collectionPath to tempDirectoryPath for cleanup in removeWatcher
    this.tempDirectoryMap[collectionPath] = tempDirectoryPath;

    // Ignore metadata.json file
    const ignored = (filepath) => {
      const basename = path.basename(filepath);
      return basename === 'metadata.json';
    };

    const watcher = chokidar.watch(tempDirectoryPath, {
      ignoreInitial: true, // Don't process existing files
      usePolling: isWSLPath(tempDirectoryPath) ? true : false,
      ignored,
      persistent: true,
      ignorePermissionErrors: true,
      awaitWriteFinish: {
        stabilityThreshold: 80,
        pollInterval: 10
      },
      depth: 1, // Only watch the temp directory itself, not subdirectories
      disableGlobbing: true
    });

    // Wrapper function to handle temp directory files
    const addTempFile = async (pathname) => {
      // Skip metadata.json
      if (path.basename(pathname) === 'metadata.json') {
        return;
      }

      // Get the actual collection path from metadata
      const actualCollectionPath = this.getCollectionPathFromTempDirectory(tempDirectoryPath);
      if (!actualCollectionPath) {
        console.error(`Could not determine collection path for temp directory: ${tempDirectoryPath}`);
        return;
      }

      // Use the collection format from the actual collection
      const format = getCollectionFormat(actualCollectionPath);

      // Only process request files
      if (hasRequestExtension(pathname, format)) {
        // Call the regular add function with the actual collection path
        // This will hydrate and send the file to the renderer
        await add(win, pathname, collectionUid, actualCollectionPath, false, this);
      }
    };
    const unlinkTempFile = async (pathname) => {
      // Skip metadata.json
      if (path.basename(pathname) === 'metadata.json') {
        return;
      }

      // Get the actual collection path from metadata
      const actualCollectionPath = this.getCollectionPathFromTempDirectory(tempDirectoryPath);
      if (!actualCollectionPath) {
        console.error(`Could not determine collection path for temp directory: ${tempDirectoryPath}`);
        return;
      }

      // Use the collection format from the actual collection
      const format = getCollectionFormat(actualCollectionPath);

      // Only process request files
      if (hasRequestExtension(pathname, format)) {
        // Call the regular unlink function with the actual collection path
        await unlink(win, pathname, collectionUid, actualCollectionPath);
      }
    };

    watcher
      .on('add', (pathname) => addTempFile(pathname))
      .on('unlink', (pathname) => unlinkTempFile(pathname))
      .on('error', (error) => {
        console.error(`An error occurred in the temp directory watcher for: ${tempDirectoryPath}`, error);
      });

    this.watchers[tempDirectoryPath] = watcher;
  }

  getAllWatcherPaths() {
    return Object.entries(this.watchers)
      .filter(([path, watcher]) => !!watcher)
      .map(([path, _watcher]) => path);
  }

  closeAllWatchers() {
    const pending = [];
    for (const [watchPath, watcher] of Object.entries(this.watchers)) {
      try {
        const result = watcher?.close();
        if (result && typeof result.then === 'function') pending.push(result);
      } catch (err) {}
    }
    this.watchers = {};
    return Promise.allSettled(pending);
  }
}

const collectionWatcher = new CollectionWatcher();

module.exports = collectionWatcher;
