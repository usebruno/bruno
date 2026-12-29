import { join } from 'node:path';
import { createTestDatabase, tableNames, type TestDatabase } from '../utils';
import { migrations } from '../../src/generated/node/migrations';

const { DB } = require('../../src/node/db');

const RUNS_MIGRATION = 10;
const EARLIER_MIGRATIONS = migrations.filter((migration: { sequence: number }) => migration.sequence < RUNS_MIGRATION);
const COLLECTION = { workspace_uid: 'ws-1', collection_uid: 'col-1' };
const ITERATION = { ...COLLECTION, iteration_index: 0 };

describe('runs tables', () => {
  let database: TestDatabase;
  let execute: (name: string, params?: Record<string, unknown>) => any;

  const raw = () => (database.db as any)._db;

  const insertRun = (runUid: string, columns: Record<string, unknown> = {}) => {
    const row: Record<string, unknown> = {
      run_uid: runUid, ...COLLECTION, name: 'api', status: 'passed', started_at: 1, iteration_count: 1, created_at: 1, updated_at: 1, ...columns
    };
    const names = Object.keys(row);
    return raw().prepare(`INSERT INTO runs (${names.join(', ')}) VALUES (${names.map((name) => `@${name}`).join(', ')}) RETURNING id`).get(row).id;
  };

  const addEntry = (requestUid: string, runId: number | null = null) => {
    const log = execute('insert_request_log', {
      request_uid: requestUid, protocol: 'http', request_method: null, request_url: null,
      collection_environment: null, global_environment: null, created_at: 1
    });
    execute('insert_runner_entry', { request_log_id: log.id, ...ITERATION, item_uid: 'item-1', created_at: 1 });
    raw().prepare('UPDATE runner_entries SET run_id = ? WHERE request_log_id = ?').run(runId, log.id);
  };

  const entryUids = () => raw()
    .prepare('SELECT request_uid FROM runner_entries JOIN request_logs ON request_logs.id = request_log_id ORDER BY request_uid')
    .all()
    .map((row: any) => row.request_uid);

  beforeEach(() => {
    database = createTestDatabase();
    execute = (name, params = {}) => database.statements!.execute(name, params);
  });

  afterEach(() => database.cleanup());

  it('keeps the stored requests of an earlier database, and rolls back to its schema', () => {
    const columnsOf = (db: any, table: string) => db._db.prepare(`SELECT name FROM pragma_table_xinfo('${table}')`).all().map((row: any) => row.name);
    const path = join(database.directory, 'upgraded.db');
    const before = new DB(path, EARLIER_MIGRATIONS);
    const earlierColumns = { entries: columnsOf(before, 'runner_entries'), logs: columnsOf(before, 'request_logs') };
    before._db.exec(`
      INSERT INTO request_logs (request_uid, protocol, created_at, updated_at) VALUES ('req-1', 'http', 1, 1);
      INSERT INTO runner_entries (request_log_id, workspace_uid, collection_uid, item_uid, created_at, updated_at) VALUES (1, 'ws-1', 'col-1', 'item-1', 1, 1);
    `);
    before.close();

    const upgraded = new DB(path, migrations);
    expect(tableNames(upgraded)).toContain('runs');
    expect(upgraded._db.prepare('SELECT run_id, status FROM runner_entries').all()).toEqual([{ run_id: null, status: null }]);
    upgraded._db.exec(`
      INSERT INTO runs (run_uid, workspace_uid, collection_uid, name, status, started_at, iteration_count, created_at, updated_at)
        VALUES ('run-1', 'ws-1', 'col-1', 'api', 'passed', 1, 1, 1, 1);
      UPDATE runner_entries SET run_id = 1;
    `);
    upgraded.close();

    const rolledBack = new DB(path, EARLIER_MIGRATIONS);
    expect(tableNames(rolledBack)).not.toContain('runs');
    expect(columnsOf(rolledBack, 'runner_entries')).toEqual(earlierColumns.entries);
    expect(columnsOf(rolledBack, 'request_logs')).toEqual(earlierColumns.logs);
    expect(rolledBack._db.prepare('SELECT COUNT(*) AS count FROM runner_entries').get().count).toBe(1);
    rolledBack.close();
  });

  it.each(['collection_environment', 'global_environment', 'config', 'summary'])('rejects a %s that is not JSON', (column) => {
    expect(() => insertRun('run-1', { [column]: 'Staging' })).toThrow(/malformed JSON|CHECK constraint failed/);
  });

  it('reads the environment names out of the stored environments', () => {
    insertRun('run-1', { collection_environment: '{"name":"staging"}' });

    expect(raw().prepare('SELECT collection_environment_name, global_environment_name FROM runs').get())
      .toEqual({ collection_environment_name: 'staging', global_environment_name: null });
  });

  it('keeps the data file of a run through the unreferenced file sweep', async () => {
    const used = await database.files!.write('id\n1', { contentType: 'text/csv' });
    const unused = await database.files!.write('id\n2', { contentType: 'text/csv' });
    insertRun('run-1', { data_file_id: used.id, data_file_name: 'rows.csv' });

    await database.files!.collect();

    expect(database.files!.stat(used.id)).not.toBeNull();
    expect(database.files!.stat(unused.id)).toBeNull();
  });

  describe('entries of a saved run', () => {
    beforeEach(() => {
      addEntry('saved', insertRun('run-1'));
      addEntry('unsaved');
    });

    it('are left out when the runner lists its requests', () => {
      const rows = execute('list_runner_entries', { ...ITERATION, limit: 10, offset: 0 });

      expect(rows.map((row: any) => row.requestUid)).toEqual(['unsaved']);
    });

    it('are left out when the runner reads one request', () => {
      expect(execute('get_runner_entry', { ...ITERATION, request_uid: 'unsaved' })).toMatchObject({ requestUid: 'unsaved' });
      expect(execute('get_runner_entry', { ...ITERATION, request_uid: 'saved' })).toBeUndefined();
    });

    it.each([
      ['delete_unsaved_runner_entries', {}],
      ['delete_collection_runner_entries', { collection_uid: 'col-1' }]
    ])('are kept by %s', (name, params) => {
      expect(execute(name, params)).toHaveLength(1);
      expect(entryUids()).toEqual(['saved']);
    });

    it('are deleted with their workspace, before its runs', () => {
      expect(() => execute('delete_workspace_runs', { workspace_uid: 'ws-1' })).toThrow(/FOREIGN KEY constraint failed/);

      execute('delete_workspace_runner_entries', { workspace_uid: 'ws-1' });
      execute('delete_workspace_runs', { workspace_uid: 'ws-1' });

      expect(entryUids()).toEqual([]);
      expect(raw().prepare('SELECT COUNT(*) AS count FROM runs').get().count).toBe(0);
    });
  });
});
