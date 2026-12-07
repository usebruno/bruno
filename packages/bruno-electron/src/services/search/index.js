const fs = require('node:fs');
const path = require('node:path');
const { utilityProcess } = require('electron');
const { buildTree } = require('../mount/tree-builder');
const { defaultClassify, hashFileAsync, FOLDER_ROOT_BASENAMES } = require('../../utils/mount');
const { getPool, JobType, JobPriority } = require('../pool');
const { getSearchIndex } = require('../search-index');
const { ingestBatch, getIndexWriteCount } = require('../search-index/ingest');
const { getRequestUid } = require('../../cache/requestUids');
const { prioritizeSearchHits, clearSearchHits } = require('../mount/parse-queue');

const RIPGREP_PROCESS_FILE = path.join(__dirname, 'ripgrep-process.js');
const STATUS_INTERVAL_MS = 150;

const toTreeEntry = (relativePath, data = {}, error = undefined) => {
  let treeData;
  if (defaultClassify(relativePath)?.type === 'folder') {
    const meta = data.meta || data.info || {};
    treeData = { meta: { name: meta.name, seq: meta.seq } };
  } else {
    treeData = {
      name: data.name,
      type: data.type,
      seq: data.seq,
      request: { method: data.request?.method, url: data.request?.url }
    };
  }
  return error ? { data: treeData, error: { message: error.message } } : { data: treeData };
};

const fromIndex = (relativePath, rowsByPath, foldersByPath) => {
  if (defaultClassify(relativePath)?.type === 'folder') {
    const folder = foldersByPath.get(path.dirname(relativePath));
    return folder && toTreeEntry(relativePath, { meta: { name: folder.name, seq: folder.seq } });
  }
  const row = rowsByPath.get(relativePath);
  return row && toTreeEntry(relativePath, {
    name: row.requestName,
    type: row.requestProtocol || 'http-request',
    seq: row.requestSeq,
    request: { method: row.requestType ?? undefined, url: row.requestUrl ?? undefined }
  });
};

const withFolderFiles = (probedDirs, relativePaths) => {
  const files = new Set(relativePaths);
  for (const relativePath of relativePaths) {
    for (let dir = path.dirname(relativePath); dir !== '.' && !probedDirs.has(dir); dir = path.dirname(dir)) {
      probedDirs.add(dir);
      for (const basename of FOLDER_ROOT_BASENAMES) files.add(path.join(dir, basename));
    }
  }
  return [...files];
};

const jobKey = (collectionPath, relativePath) => `${collectionPath}\0${relativePath}`;

// Cap concurrent stat/hash checks so a 200-path ripgrep batch does not open hundreds of files at once.
const VERSION_CHECK_CONCURRENCY = 16;

const mapPool = async (items, concurrency, mapper) => {
  const results = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await mapper(items[index], index);
    }
  });
  await Promise.all(workers);
  return results;
};

// 'current' = same content as indexed; 'touched' = same content but a new mtime worth remembering
const checkIndexedVersion = async (absolutePath, indexed) => {
  const stat = await fs.promises.stat(absolutePath, { bigint: true });
  if (indexed.mtime !== null && indexed.mtime !== undefined && BigInt(indexed.mtime) === stat.mtimeNs) return { state: 'current' };
  if (indexed.hash && (await hashFileAsync(absolutePath)) === indexed.hash) return { state: 'touched', mtime: stat.mtimeNs };
  return { state: 'stale' };
};

class SearchService {
  #host = null;
  #nextId = 0;
  #active = null;
  #ingestQueue = [];
  #countCache = null;
  #statusTimer = null;

  #getHost() {
    if (this.#host) return this.#host;

    const host = utilityProcess.fork(RIPGREP_PROCESS_FILE, [], { serviceName: 'Bruno Search' });
    host.on('message', (message) => {
      const active = this.#active;
      if (!active || message.id !== active.id) return;
      if (message.type === 'batch') {
        active.onMessage(message);
        prioritizeSearchHits(message.root, message.paths);
        void this.#backfill(active, message.root, message.paths);
        return;
      }
      if (message.type === 'done') {
        active.searching = false;
        this.#settle(active);
      }
    });
    host.on('exit', () => {
      if (this.#host !== host) return;
      this.#host = null;
      const active = this.#active;
      if (active?.searching) {
        active.searching = false;
        this.#settle(active);
      }
    });

    this.#host = host;
    return host;
  }

  #countIndexMatches(roots, query) {
    if (!query) return 0;
    // the scan can't use an index, and status ticks fire while nothing new was indexed
    const key = `${getIndexWriteCount()}\0${query}\0${roots.join('\0')}`;
    if (this.#countCache?.key === key) return this.#countCache.value;
    const value = this.#computeIndexMatches(roots, query);
    if (value !== null) this.#countCache = { key, value };
    return value ?? 0;
  }

  #computeIndexMatches(roots, query) {
    try {
      const searchIndex = getSearchIndex();
      return roots.reduce(
        (sum, root) => sum + searchIndex.countRequestsInCollection(query, root),
        0
      );
    } catch (err) {
      console.warn('[search] match count unavailable', err);
      return null;
    }
  }

  #emitStatus() {
    clearTimeout(this.#statusTimer);
    this.#statusTimer = null;
    this.#flushIngest();
    const active = this.#active;
    if (!active) return;
    active.onMessage({
      type: 'status',
      id: active.id,
      indexing: active.searching || active.pending > 0,
      matchCount: this.#countIndexMatches(active.roots, active.query)
    });
  }

  #scheduleStatus() {
    if (this.#statusTimer) return;
    this.#statusTimer = setTimeout(() => this.#emitStatus(), STATUS_INTERVAL_MS);
    this.#statusTimer.unref?.();
  }

  #settle(active) {
    if (this.#active === active && !active.searching && active.pending === 0) {
      active.versions.clear();
      this.#emitStatus();
    } else {
      this.#scheduleStatus();
    }
  }

  search({ roots, query, ignore, id: clientId }, onMessage) {
    this.#stopActive();
    const id = Number.isInteger(clientId) && clientId > 0 ? clientId : ++this.#nextId;
    if (id > this.#nextId) this.#nextId = id;
    this.#active = {
      id,
      roots,
      query,
      onMessage,
      searching: true,
      pending: 0,
      jobs: new Map(),
      versions: new Map(),
      windows: new Map()
    };
    this.#emitStatus();
    this.#getHost().postMessage({ type: 'search', id, roots, query, ignore });
    return id;
  }

  cancel() {
    this.#stopActive();
    this.#host?.postMessage({ type: 'cancel' });
  }

  #stopActive() {
    const active = this.#active;
    if (!active) return;
    this.#active = null;
    clearSearchHits();
    // Drop queued ingest objects immediately so a superseded search cannot retain parse results.
    this.#ingestQueue = [];
    const queued = [...active.jobs.values()].map((job) => job.promise);
    if (queued.length) getPool().cancelQueued(queued);
  }

  async #backfill(active, root, relativePaths) {
    if (!relativePaths.length) return;

    active.pending += 1;
    try {
      const unindexed = await this.#unindexed(active, root, relativePaths);
      if (this.#active !== active) return;
      for (const relativePath of unindexed) this.#schedule(active, root, relativePath, JobPriority.index);
    } catch (err) {
      console.warn('[search] backfill failed', err);
    } finally {
      active.pending -= 1;
      this.#settle(active);
    }
  }

  async #unindexed(active, root, relativePaths) {
    let versions = active.versions.get(root);
    if (!versions) {
      versions = new Map();
      active.versions.set(root, versions);
    }
    // Only pull metadata for paths we have not already checked — avoids O(collection) Maps on large trees.
    const missing = relativePaths.filter((relativePath) => !versions.has(relativePath));
    if (missing.length) {
      const found = getSearchIndex().entriesForPaths(root, missing);
      for (const relativePath of missing) {
        versions.set(relativePath, found.get(relativePath) ?? null);
      }
    }
    const touched = [];
    const results = await mapPool(relativePaths, VERSION_CHECK_CONCURRENCY, async (relativePath) => {
      const indexed = versions.get(relativePath);
      if (!indexed) return relativePath;
      // Same search session already confirmed this path — skip another main-thread stat/hash.
      if (indexed.verified) return null;
      try {
        const check = await checkIndexedVersion(path.join(root, relativePath), indexed);
        if (check.state === 'touched') {
          touched.push({ collectionPath: root, relativePath, mtime: check.mtime, hash: indexed.hash });
          versions.set(relativePath, { ...indexed, mtime: check.mtime, verified: true });
          return null;
        }
        if (check.state === 'current') {
          versions.set(relativePath, { ...indexed, verified: true });
          return null;
        }
        return relativePath;
      } catch (_) {
        // unreadable or deleted — do not trust the index row
        return relativePath;
      }
    });
    if (touched.length) ingestBatch({ touched });
    return results.filter(Boolean);
  }

  #schedule(active, collectionPath, relativePath, priority) {
    const key = jobKey(collectionPath, relativePath);
    const existing = active.jobs.get(key);
    if (existing) return existing.result;

    const promise = getPool().run(
      JobType.ParseFile,
      { collectionPath, relativePath, ...defaultClassify(relativePath) },
      { priority }
    );
    const job = { promise, priority };
    active.jobs.set(key, job);
    active.pending += 1;
    job.result = Promise.resolve(promise)
      .then((result) => {
        this.#queueIngest(collectionPath, result);
        return result;
      }, () => null)
      .finally(() => {
        active.jobs.delete(key);
        active.pending -= 1;
        this.#settle(active);
      });
    return job.result;
  }

  #queueIngest(collectionPath, result) {
    this.#ingestQueue.push({ collectionPath, result });
    this.#scheduleStatus();
  }

  #flushIngest() {
    if (!this.#ingestQueue.length) return;
    const parsed = this.#ingestQueue;
    this.#ingestQueue = [];
    ingestBatch({ parsed });
  }

  #promote(active, collectionPath, relativePaths, priority) {
    const jobs = relativePaths
      .map((relativePath) => active.jobs.get(jobKey(collectionPath, relativePath)))
      .filter((job) => job && priority < job.priority);
    if (!jobs.length || !getPool().prioritize(jobs.map((job) => job.promise), priority)) return;
    for (const job of jobs) job.priority = priority;
  }

  // Reads only the window's rows: re-reading the whole collection per request is O(collection) while indexing
  #lookupWindow(collectionPath, wanted) {
    const searchIndex = getSearchIndex();
    const requestPaths = [];
    const folderPaths = [];
    for (const relativePath of wanted) {
      if (defaultClassify(relativePath)?.type === 'folder') folderPaths.push(path.dirname(relativePath));
      else requestPaths.push(relativePath);
    }
    return {
      rowsByPath: new Map(searchIndex.rowsForPaths(collectionPath, requestPaths).map((row) => [row.requestPath, row])),
      foldersByPath: new Map(searchIndex.foldersForPaths(collectionPath, folderPaths).map((row) => [row.folderPath, row]))
    };
  }

  async resolveWindow({ id, collectionPath, relativePaths }) {
    const active = this.#active;
    if (!active || id !== active.id) return { stale: true };
    collectionPath = path.resolve(collectionPath);
    if (!active.roots.some((root) => path.resolve(root) === collectionPath)) {
      throw new Error('Collection path is not part of the active search');
    }
    this.#flushIngest();
    let collection = active.windows.get(collectionPath);
    if (!collection) {
      collection = { resolved: new Set(), probedDirs: new Set() };
      active.windows.set(collectionPath, collection);
    }

    const wanted = withFolderFiles(collection.probedDirs, relativePaths).filter((relativePath) => !collection.resolved.has(relativePath));
    const { rowsByPath, foldersByPath } = this.#lookupWindow(collectionPath, wanted);
    // version-check request rows before serving them; folder files use a different table
    const requestPaths = wanted.filter((relativePath) => defaultClassify(relativePath)?.type !== 'folder');
    const changed = new Set(await this.#unindexed(active, collectionPath, requestPaths));
    if (this.#active !== active) return { stale: true };
    const windowEntries = new Map();
    const toParse = [];

    for (const relativePath of wanted) {
      const entry = !changed.has(relativePath) && fromIndex(relativePath, rowsByPath, foldersByPath);
      if (entry) {
        windowEntries.set(relativePath, entry);
      } else {
        toParse.push(relativePath);
      }
    }

    this.#promote(active, collectionPath, toParse, JobPriority.search);
    const parsed = await Promise.all(toParse.map((relativePath) => this.#schedule(active, collectionPath, relativePath, JobPriority.search)));
    if (this.#active !== active) return { stale: true };

    for (const result of parsed) {
      if (result) windowEntries.set(result.relativePath, toTreeEntry(result.relativePath, result.data, result.error));
    }
    for (const relativePath of windowEntries.keys()) collection.resolved.add(relativePath);

    return { items: buildTree(collectionPath, windowEntries, { uidFor: getRequestUid }).items };
  }

  shutdown() {
    clearTimeout(this.#statusTimer);
    this.#statusTimer = null;
    this.#active = null;
    const host = this.#host;
    this.#host = null;
    host?.kill();
  }
}

module.exports = { SearchService };
