const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

jest.mock('../sqlite', () => ({
  getStatements: jest.fn(),
  getFiles: jest.fn(),
  transaction: jest.fn(),
  withSecureDelete: jest.fn((callback) => callback())
}));
jest.mock('../../store/preferences', () => ({ getPreferences: () => ({ response: { maxPreviewSizeMB: 1 } }) }));

describe('collection-runs service', () => {
  let database;
  let filesDir;
  let requestLogs;
  let collectionRuns;

  const raw = () => database.db._db;
  const pluck = (sql) => raw().prepare(sql).all().map((row) => Object.values(row)[0]);
  const runUids = () => pluck('SELECT run_uid FROM runs ORDER BY run_uid');
  const logUids = () => pluck('SELECT request_uid FROM request_logs ORDER BY request_uid');

  const saveRun = async (runUid, workspaceUid) => {
    const dataFile = await database.files.write(`id\n${runUid}`, { contentType: 'text/csv' });
    raw().prepare(`
      INSERT INTO runs (run_uid, workspace_uid, collection_uid, name, status, started_at, iteration_count, data_file_id, created_at, updated_at)
      VALUES (?, ?, 'col-1', 'api', 'passed', 1, 1, ?, 1, 1)
    `).run(runUid, workspaceUid, dataFile.id);

    const requestUid = `${runUid}-request`;
    requestLogs.open({
      requestUid,
      itemType: 'http-request',
      request: { method: 'GET', url: 'https://example.com' },
      views: ['runner'],
      workspaceUid,
      collectionUid: 'col-1',
      itemUid: 'item-1',
      createdAt: 1
    });
    raw().prepare(`
      UPDATE runner_entries SET run_id = (SELECT id FROM runs WHERE run_uid = ?)
      WHERE request_log_id = (SELECT id FROM request_logs WHERE request_uid = ?)
    `).run(runUid, requestUid);
    return dataFile.id;
  };

  beforeEach(() => {
    jest.resetModules();
    const sqlite = require('../sqlite');
    const { createDatabase } = require('@usebruno/sqlite');
    filesDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bruno-collection-runs-'));
    database = createDatabase(':memory:', { filesDir });
    sqlite.getStatements.mockReturnValue(database.statements);
    sqlite.getFiles.mockReturnValue(database.files);
    sqlite.transaction.mockImplementation((callback) => database.db._transaction(callback));
    ({ requestLogs } = require('../request-logs'));
    ({ collectionRuns } = require('./index'));
  });

  afterEach(() => {
    database.db.close();
    fs.rmSync(filesDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  });

  it('removes the runs of a deleted workspace with their requests, and leaves other workspaces alone', async () => {
    await saveRun('run-1', 'ws-1');
    await saveRun('run-2', 'ws-2');

    await collectionRuns.removeWorkspace('ws-1');

    expect(runUids()).toEqual(['run-2']);
    expect(logUids()).toEqual(['run-2-request']);
  });

  it('removes the data files of the removed runs, and keeps those of other workspaces', async () => {
    const removed = await saveRun('run-1', 'ws-1');
    const kept = await saveRun('run-2', 'ws-2');

    await collectionRuns.removeWorkspace('ws-1');

    expect(database.files.stat(removed)).toBeNull();
    expect(database.files.stat(kept)).not.toBeNull();
  });

  it('keeps the requests and the data file when the runs cannot be removed', async () => {
    const dataFile = await saveRun('run-1', 'ws-1');
    raw().exec(`CREATE TRIGGER refuse_delete BEFORE DELETE ON runs BEGIN SELECT RAISE(ABORT, 'refused'); END`);

    await expect(collectionRuns.removeWorkspace('ws-1')).rejects.toThrow('refused');

    expect(runUids()).toEqual(['run-1']);
    expect(logUids()).toEqual(['run-1-request']);
    expect(pluck('SELECT COUNT(*) FROM runner_entries')).toEqual([1]);
    expect(database.files.stat(dataFile)).not.toBeNull();
  });
});
