const fs = require('node:fs');
const path = require('path');
const { app } = require('electron');
const { createDatabase } = require('@usebruno/sqlite');
const { getFileStoreKey } = require('../../store/file-store-key');

let service = null;

const LEGACY_FILE_INDEX_DB = 'mount-snapshots.db';
const LEGACY_FILE_INDEX_SUFFIXES = ['', '-journal', '-wal', '-shm'];

const removeLegacyFileIndex = () => {
  const legacyPath = path.join(app.getPath('userData'), LEGACY_FILE_INDEX_DB);
  if (!fs.existsSync(legacyPath)) return;

  for (const suffix of LEGACY_FILE_INDEX_SUFFIXES) {
    try {
      fs.rmSync(legacyPath + suffix, { force: true, maxRetries: 3 });
    } catch (err) {
      console.warn(`failed to remove ${LEGACY_FILE_INDEX_DB}${suffix}: `, err);
    }
  }
};

const fileStoreKey = () => {
  try {
    return getFileStoreKey();
  } catch (error) {
    console.error('[sqlite] stored files will not be encrypted:', error.message);
    return undefined;
  }
};

class SqliteService {
  _db = null;
  _statements = null;
  _files = null;
  _activeSecureDeletes = 0;
  constructor() {
    const userData = app.getPath('userData');
    const { db, statements, files } = createDatabase(path.join(userData, 'bruno.db'), {
      pragmas: { auto_vacuum: 'INCREMENTAL', journal_mode: 'WAL', synchronous: 'NORMAL' },
      filesDir: path.join(userData, 'sqlite-files'),
      inlineMaxBytes: 1024 * 1024,
      encryptionKey: fileStoreKey()
    });
    this._db = db;
    this._statements = statements;
    this._files = files;
    removeLegacyFileIndex();
  }

  get statements() {
    return this._statements;
  }

  get files() {
    return this._files;
  }

  get db() {
    return this._db;
  }

  shutdown() {
    if (this._db) {
      this._db.close();
      this._db = null;
      this._statements = null;
      this._files = null;
    }
  }

  async withSecureDelete(callback) {
    const raw = this._db?._db;
    if (!raw) return callback();

    if (this._activeSecureDeletes === 0) raw.exec('PRAGMA secure_delete = ON');
    this._activeSecureDeletes += 1;

    try {
      return await callback();
    } finally {
      this._activeSecureDeletes -= 1;
      if (this._activeSecureDeletes === 0) this._endSecureDelete(raw);
    }
  }

  _endSecureDelete(raw) {
    try {
      raw.exec('PRAGMA secure_delete = OFF');
      raw.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    } catch (err) {
      console.warn('failed to flush securely deleted pages: ', err);
    }
  }

  async reclaimDiskSpace({
    pagesBatchSize = 500,
    pagesBatchDelayMs = 30,
    maxReclaimDurationMs = 4000,
    busyTimeoutMs = 500
  } = {}) {
    const raw = this._db?._db;
    if (!raw) return;

    try {
      raw.exec(`PRAGMA busy_timeout = ${busyTimeoutMs}`);

      if (raw.prepare('PRAGMA auto_vacuum').get().auto_vacuum !== 2) {
        raw.exec('VACUUM');
      }

      const start = Date.now();
      while (Date.now() - start < maxReclaimDurationMs) {
        if (raw.prepare('PRAGMA freelist_count').get().freelist_count === 0) break;
        try {
          raw.exec(`PRAGMA incremental_vacuum(${pagesBatchSize})`);
        } catch (err) { }
        await new Promise((resolve) => setTimeout(resolve, pagesBatchDelayMs));
      }
    } catch (err) {
      console.warn('failed to reclaim disk space: ', err);
    }
  }
}

const openDatabase = () => {
  if (service) return;
  service = new SqliteService();
};

const shutdown = () => {
  if (service) {
    service.shutdown();
    service = null;
  }
};

const unavailable = (operation) => {
  console.warn(`[sqlite] the database is unavailable, skipped ${operation}`);
  return new Error(`The database is unavailable, cannot run ${operation}`);
};

const unavailableStatements = {
  execute(name) {
    throw unavailable(`statement "${name}"`);
  }
};

const getStatements = () => service?.statements ?? unavailableStatements;

const unavailableFiles = {
  async write() {
    throw unavailable('a file write');
  },
  findMany(ids) {
    throw unavailable(`a read of files ${ids.join(', ')}`);
  },
  async remove(id) {
    throw unavailable(`a removal of file ${id}`);
  },
  async collect() {
    throw unavailable('a file collection');
  }
};

const getFiles = () => service?.files ?? unavailableFiles;

const transaction = (callback) => {
  const db = service?.db;
  if (!db) throw unavailable('a transaction');
  return db._transaction(callback);
};

const withSecureDelete = (callback) => (service ? service.withSecureDelete(callback) : callback());

const collectOrphanedFiles = () => withSecureDelete(() => getFiles().collect());

const reclaimDiskSpace = (options) => (service ? service.reclaimDiskSpace(options) : Promise.resolve());

module.exports = { openDatabase, shutdown, getStatements, getFiles, transaction, withSecureDelete, collectOrphanedFiles, reclaimDiskSpace };
