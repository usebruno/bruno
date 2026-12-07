const fs = require('fs');
const os = require('os');
const path = require('path');
const fsExtra = require('fs-extra');
const { ipcMain, app } = require('electron');
const { getCertsAndProxyConfig } = require('./network/cert-utils');
const { makeAxiosInstance } = require('./network/axios-instance');
const { getCollectionFormat } = require('../utils/filesystem');
const {
  readCollectionFolder,
  hashCollectionFiles,
  planCollectionSync,
  resolvePlanConflicts,
  alignToDisk,
  applyCollectionSync
} = require('../utils/collection-sync');
const { writeCollectionToDisk } = require('./collection');
const { toPathKey } = require('../utils/path-keys');

// The same folder spelled another way (case or separators on Windows) shares its sync state.
const collectionKey = (collectionPath) => toPathKey(path.resolve(collectionPath));

// Per collection folder: the source it syncs from and the files the last sync wrote.
// Kept outside the collection, so a sync never conflicts with its own bookkeeping.
const getStatePath = () => path.join(app.getPath('userData'), 'collection-sync', 'state.json');

// The sync state of every collection. Only a missing file is an empty state: a file that cannot be read stops the
// sync, so a save never drops the records of other collections. A file that is not valid JSON is moved aside (kept,
// not overwritten) and sync starts over from an empty state.
const loadState = () => {
  const statePath = getStatePath();
  let text;
  try {
    text = fs.readFileSync(statePath, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') {
      return {};
    }
    throw new Error(`Could not read the Collection Sync state (${error.code || error.message}); try again`);
  }
  try {
    const state = JSON.parse(text);
    if (state && typeof state === 'object' && !Array.isArray(state)) {
      return state;
    }
  } catch {
    // handled below
  }
  const aside = `${statePath}.invalid-${Date.now()}`;
  fs.renameSync(statePath, aside);
  console.warn(`Collection Sync: the state file was not valid JSON; moved it to ${aside}`);
  return {};
};

const saveState = (state) => {
  const statePath = getStatePath();
  fsExtra.ensureDirSync(path.dirname(statePath));
  fs.writeFileSync(`${statePath}.tmp`, JSON.stringify(state, null, 2), 'utf8');
  fs.renameSync(`${statePath}.tmp`, statePath);
};

const isHttpUrl = (value) => {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
};

const isCollectionFolder = (collectionPath) =>
  typeof collectionPath === 'string'
  && path.isAbsolute(collectionPath)
  && ['opencollection.yml', 'bruno.json'].some((file) => fs.existsSync(path.join(collectionPath, file)));

const MAX_DOWNLOAD_SIZE = 50 * 1024 * 1024;

/**
 * Downloads the OpenCollection file (YAML or JSON) a collection syncs from, with the collection's proxy and client
 * certificate settings. Returns its text; the app imports it the way it imports a picked collection file.
 */
const downloadCollectionSyncFile = async ({ collectionUid, collectionPath, url: sourceUrl }) => {
  if (!isCollectionFolder(collectionPath)) {
    throw new Error('Not a collection folder');
  }
  if (!isHttpUrl(sourceUrl)) {
    throw new Error('The URL must start with http:// or https:// and point to the collection file');
  }
  const { proxyMode, proxyConfig, httpsAgentRequestFields, interpolationOptions } = await getCertsAndProxyConfig({
    collectionUid,
    collection: { promptVariables: {} },
    request: { url: sourceUrl },
    envVars: {},
    runtimeVariables: {},
    processEnvVars: {},
    collectionPath,
    globalEnvironmentVariables: {}
  });
  const axiosInstance = makeAxiosInstance({ proxyMode, proxyConfig, httpsAgentRequestFields, interpolationOptions });
  // An https URL must stay https: a redirect to http would let anyone on the network change the collection while
  // the dialog shows no warning for it.
  const secure = new URL(sourceUrl).protocol === 'https:';
  const downgradeError = () => new Error(`${sourceUrl} redirects to a plain http:// address; refusing to download the collection over http`);
  let response;
  try {
    response = await axiosInstance.get(sourceUrl, {
      headers: { 'Cache-Control': 'no-cache', 'Pragma': 'no-cache' },
      responseType: 'arraybuffer',
      timeout: 60000,
      maxContentLength: MAX_DOWNLOAD_SIZE,
      beforeRedirect: (options) => {
        if (secure && options.protocol === 'http:') {
          throw downgradeError();
        }
      }
    });
  } catch (error) {
    if (error.message?.includes('refusing to download the collection over http')) {
      throw downgradeError();
    }
    if (error.response) {
      throw new Error(`Could not download the collection: ${error.response.status} ${error.response.statusText || ''}`.trim());
    }
    if (/maxContentLength/i.test(error.message || '')) {
      throw new Error('The collection file is too large (over 50 MB)');
    }
    if (error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT' || /timeout/i.test(error.message || '')) {
      throw new Error(`The download from ${sourceUrl} timed out`);
    }
    throw new Error(`Could not reach ${sourceUrl} (${error.code || error.cause?.code || error.name || 'unknown'})`);
  }
  const finalUrl = response.request?.res?.responseUrl;
  if (secure && finalUrl && new URL(finalUrl).protocol !== 'https:') {
    throw downgradeError();
  }
  return Buffer.from(response.data).toString('utf8');
};

// The files a collection as the importers produce it (for example from a single OpenCollection YAML file) has on disk,
// written the way an import writes them, in the format of the collection that syncs.
const collectionToFiles = async (collection, format, targetPath) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bruno-collection-sync-'));
  try {
    const stagingPath = path.join(tmpDir, 'collection');
    // Paths the files keep (such as an OpenAPI spec file) are relative to the collection they end up in.
    await writeCollectionToDisk(collection, stagingPath, format, { relativeTo: targetPath });
    return readCollectionFolder(stagingPath);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
};

// Reads the files of a source: { type: 'collection', collection, sourceUrl? }, a collection file the app imported,
// picked from disk or downloaded from sourceUrl. Written in the format of the collection that syncs, as an import
// writes it.
const readSource = async ({ collectionPath, source }) => {
  if (source?.type !== 'collection' || !source.collection) {
    throw new Error('Unknown source');
  }
  return collectionToFiles(source.collection, getCollectionFormat(collectionPath), collectionPath);
};

// The plan, and the source files under the names they have on disk, which Apply writes.
const makePlan = (collectionPath, localHashes, sourceFiles, syncedHashes) => {
  const files = alignToDisk(collectionPath, sourceFiles, localHashes, syncedHashes);
  return { files, plan: resolvePlanConflicts(collectionPath, planCollectionSync(localHashes, files, syncedHashes)) };
};

// Whether a file the plan depends on changed: what the source has and what an earlier sync wrote. Other files (a log
// the user keeps in the folder) do not count; a changed conflict shows up in the plan's actions instead.
const changedSinceCheck = (checkedHashes, currentHashes, sourcePaths, syncedHashes) => {
  const affected = new Set([...sourcePaths, ...Object.keys(syncedHashes)]);
  return [...affected].some((relativePath) => checkedHashes.get(relativePath) !== currentHashes.get(relativePath));
};

// Per collection folder, the newest check: its id, the source files it read and the folder as it was, so Apply writes
// exactly what the user reviewed.
const checkedSources = new Map();
let lastCheckId = 0;
// Per collection folder, the id of the last check started before the dialog was closed: such a check, finishing
// later, keeps nothing.
const discardedUpTo = new Map();

// What a plan does, to tell whether a plan changed since the user reviewed it.
const planActions = (plan) => JSON.stringify({
  added: plan.added,
  updated: plan.updated,
  removed: plan.removed,
  conflicts: plan.conflicts
});

const getCollectionSyncState = ({ collectionPath }) => {
  const entry = loadState()[collectionKey(collectionPath)];
  return entry ? { sourceUrl: entry.sourceUrl, syncedAt: entry.syncedAt } : null;
};

/**
 * Reads a source and plans a sync of the collection to it. Returns the plan with the id Apply takes; a check that
 * finishes after a newer one started for the same collection does not replace the newer one.
 */
const checkCollectionSync = async ({ collectionPath, source }) => {
  if (!isCollectionFolder(collectionPath)) {
    throw new Error('Not a collection folder');
  }
  const checkId = ++lastCheckId;
  const remoteFiles = await readSource({ collectionPath, source });
  const key = collectionKey(collectionPath);
  const discarded = (discardedUpTo.get(key) || 0) >= checkId;
  const pending = checkedSources.get(key)?.pendingState;
  if (pending) {
    // An earlier Update wrote its files but could not save the sync state: save it now, so this plan starts from it.
    const allState = loadState();
    allState[key] = pending;
    saveState(allState);
    checkedSources.delete(key);
  }
  const state = loadState()[key];
  const syncedHashes = state?.syncedHashes || {};
  const localHashes = hashCollectionFiles(collectionPath);
  const { plan } = makePlan(collectionPath, localHashes, remoteFiles, syncedHashes);
  if (!discarded && (checkedSources.get(key)?.checkId || 0) < checkId) {
    checkedSources.set(key, {
      checkId,
      sourceUrl: isHttpUrl(source.sourceUrl) ? source.sourceUrl : state?.sourceUrl,
      remoteFiles,
      format: getCollectionFormat(collectionPath),
      localHashes,
      actions: planActions(plan)
    });
  }
  return { checkId, plan, firstSync: Object.keys(syncedHashes).length === 0 };
};

/**
 * Applies the check with the given id. If the collection changed since that check, applies nothing and returns
 * { changed: true } with a new plan to review; Apply with the same id then applies that plan.
 */
const applyCheckedCollectionSync = async ({ collectionPath, checkId }) => {
  const key = collectionKey(collectionPath);
  const checked = checkedSources.get(key);
  if (!checked || !isCollectionFolder(collectionPath)) {
    throw new Error('Check for updates first');
  }
  if (checked.checkId !== checkId) {
    throw new Error('A newer check replaced this one: check for updates again');
  }
  if (checked.pendingState) {
    // The files were written, but saving the sync state failed: try saving it again.
    const state = loadState();
    state[key] = checked.pendingState;
    saveState(state);
    checkedSources.delete(key);
    discardedUpTo.set(key, checkId);
    return { changed: false, plan: checked.appliedPlan, skipped: checked.skipped };
  }
  const state = loadState();
  const syncedHashes = state[key]?.syncedHashes || {};
  const localHashes = hashCollectionFiles(collectionPath);
  if (getCollectionFormat(collectionPath) !== checked.format) {
    checkedSources.delete(key);
    throw new Error('The collection changed format since the check: check for updates again');
  }
  const { plan, files } = makePlan(collectionPath, localHashes, checked.remoteFiles, syncedHashes);
  // Files edited since the check, or a plan that does something else (for example after an ignored file went away):
  // the user reviews the new plan first.
  const actions = planActions(plan);
  const sourcePaths = [...checked.remoteFiles.keys(), ...files.keys()];
  if (actions !== checked.actions || changedSinceCheck(checked.localHashes, localHashes, sourcePaths, syncedHashes)) {
    checked.localHashes = localHashes;
    checked.actions = actions;
    return { changed: true, checkId, plan, firstSync: Object.keys(syncedHashes).length === 0 };
  }
  let applied;
  try {
    applied = applyCollectionSync(collectionPath, plan, files, localHashes, syncedHashes);
  } catch (error) {
    // A write failed part way: record the files that were written, so the next sync knows it owns them.
    if (error.syncedHashes) {
      state[key] = { ...state[key], ...(checked.sourceUrl ? { sourceUrl: checked.sourceUrl } : {}), syncedHashes: error.syncedHashes };
      try {
        saveState(state);
      } catch (saveError) {
        console.error('Collection Sync: saving the state after a failed update failed', saveError);
      }
    }
    checkedSources.delete(key);
    discardedUpTo.set(key, checkId);
    throw new Error(`The update stopped part way (${error.message}). Check for updates again to finish it.`);
  }
  const entry = {
    ...(checked.sourceUrl ? { sourceUrl: checked.sourceUrl } : {}),
    syncedAt: new Date().toISOString(),
    syncedHashes: applied.syncedHashes
  };
  state[key] = entry;
  try {
    saveState(state);
  } catch (error) {
    // Kept, so Update again finishes the sync once the state can be saved.
    checked.pendingState = entry;
    checked.appliedPlan = plan;
    checked.skipped = applied.skipped;
    throw new Error(`The collection was updated, but its sync state could not be saved (${error.message}). Click Update collection again to finish.`);
  }
  checkedSources.delete(key);
  // An older check still reading its source must not keep its files after this one is applied.
  discardedUpTo.set(key, checkId);
  return { changed: false, plan, skipped: applied.skipped };
};

// Drops the source files a check keeps for Apply (up to 200 MB), for when the dialog closes without updating.
const discardCollectionSyncCheck = ({ collectionPath }) => {
  const key = collectionKey(collectionPath);
  if (checkedSources.get(key)?.pendingState) {
    // Files written but the state not saved: keep it, so the next Update of this check can still finish.
    return;
  }
  discardedUpTo.set(key, lastCheckId);
  checkedSources.delete(key);
};

const registerCollectionSyncIpc = () => {
  ipcMain.handle('renderer:get-collection-sync-state', (event, args) => getCollectionSyncState(args));
  ipcMain.handle('renderer:download-collection-sync-file', (event, args) => downloadCollectionSyncFile(args));
  ipcMain.handle('renderer:check-collection-sync', (event, args) => checkCollectionSync(args));
  ipcMain.handle('renderer:apply-collection-sync', (event, args) => applyCheckedCollectionSync(args));
  ipcMain.handle('renderer:discard-collection-sync', (event, args) => discardCollectionSyncCheck(args));
};

module.exports = registerCollectionSyncIpc;
module.exports.getCollectionSyncState = getCollectionSyncState;
module.exports.downloadCollectionSyncFile = downloadCollectionSyncFile;
module.exports.checkCollectionSync = checkCollectionSync;
module.exports.applyCheckedCollectionSync = applyCheckedCollectionSync;
module.exports.discardCollectionSyncCheck = discardCollectionSyncCheck;
