import { join } from 'node:path';
import { createTestDatabase, tableNames, type TestDatabase } from '../utils';
import { migrations } from '../../src/generated/node/migrations';
import { statements } from '../../src/generated/node/statements';

const { DB } = require('../../src/node/db');

const REQUEST_LOGS_MIGRATION = 7;
const EARLIER_MIGRATIONS = migrations.filter((migration: { sequence: number }) => migration.sequence < REQUEST_LOGS_MIGRATION);
const NEW_TABLES = ['history_entries', 'network_entries', 'request_logs', 'runner_entries', 'timeline_entries'];

describe('request logs', () => {
  let database: TestDatabase;
  let execute: (name: string, params?: Record<string, unknown>) => any;
  let logIds: Map<string, number>;

  const openLog = (requestUid: string, protocol = 'http', environments: Record<string, string | null> = {}) => {
    const log = execute('insert_request_log', {
      request_uid: requestUid,
      protocol,
      request_method: 'GET',
      request_url: 'https://example.com',
      collection_environment: null,
      global_environment: null,
      ...environments,
      created_at: 1
    });
    if (log) logIds.set(requestUid, log.id);
    return log;
  };

  const logId = (requestUid: string) => logIds.get(requestUid) ?? -1;
  const logIdsOf = (...requestUids: string[]) => JSON.stringify(requestUids.map(logId));

  const addEntry = (table: 'timeline' | 'network' | 'runner', requestUid: string, createdAt = 1) =>
    execute(`insert_${table}_entry`, {
      request_log_id: logId(requestUid),
      workspace_uid: 'ws-1',
      collection_uid: 'col-1',
      item_uid: 'item-1',
      ...(table === 'runner' ? { iteration_index: 0 } : {}),
      created_at: createdAt
    });

  const logUids = () => (database.db as any)._db.prepare('SELECT request_uid FROM request_logs ORDER BY request_uid').all().map((row: any) => row.request_uid);

  beforeEach(() => {
    database = createTestDatabase();
    logIds = new Map();
    execute = (name, params = {}) => database.statements!.execute(name, params);
  });

  afterEach(() => {
    database.cleanup();
  });

  it('replaces runner_responses with the request log tables', () => {
    const tables = tableNames(database.db);

    expect(tables).toEqual(expect.arrayContaining(NEW_TABLES));
    expect(tables).not.toContain('runner_responses');
  });

  it.each(['collection_environment', 'global_environment'])('rejects a %s that is not JSON', (column) => {
    expect(() => openLog('req-1', 'http', { [column]: 'Staging' })).toThrow(/CHECK constraint failed/);
    expect(logUids()).toEqual([]);
  });

  it('keeps a request log while any entry table references it', () => {
    openLog('timeline-only');
    openLog('network-only');
    openLog('runner-only');
    openLog('history-only');
    openLog('orphan');
    addEntry('timeline', 'timeline-only');
    addEntry('network', 'network-only');
    addEntry('runner', 'runner-only');
    (database.db as any)._db
      .prepare(`INSERT INTO history_entries (request_log_id, workspace_uid, collection_uid, item_uid, created_at, updated_at) VALUES (?, 'ws-1', 'col-1', 'item-1', 1, 1)`)
      .run(logId('history-only'));

    execute('delete_unreferenced_request_logs', { request_log_ids: logIdsOf('timeline-only', 'network-only', 'runner-only', 'history-only', 'orphan') });

    expect(logUids()).toEqual(['history-only', 'network-only', 'runner-only', 'timeline-only']);
  });

  it('sweeps only the request logs it is given', () => {
    openLog('cleared');
    openLog('untouched');

    execute('delete_unreferenced_request_logs', { request_log_ids: logIdsOf('cleared') });

    expect(logUids()).toEqual(['untouched']);
  });

  it('sweeps look up the given request logs by key instead of scanning request_logs', () => {
    const { sql } = statements.find((statement) => statement.name === 'delete_unreferenced_request_logs')!;
    const plan = (database.db as any)._db
      .prepare(`EXPLAIN QUERY PLAN ${sql}`)
      .all({ request_log_ids: '[]' })
      .map((row: { detail: string }) => row.detail)
      .join(' ');

    expect(plan).toMatch(new RegExp(`SEARCH request_logs USING (INTEGER PRIMARY KEY \\(rowid=\\?\\)|(COVERING )?INDEX \\S+ \\(request_log_id=\\?\\))`));
    expect(plan).not.toContain('SCAN request_logs');
  });

  it('finds every row that references a file by index', () => {
    const raw = (database.db as any)._db;
    const referrers = raw
      .prepare(`SELECT m.name AS ref_table FROM sqlite_master m JOIN pragma_foreign_key_list(m.name) fk WHERE m.type = 'table' AND fk."table" = 'files'`)
      .all()
      .map((row: { ref_table: string }) => row.ref_table);
    const plan = raw
      .prepare('EXPLAIN QUERY PLAN DELETE FROM files WHERE id = ?')
      .all(1)
      .map((row: { detail: string }) => row.detail)
      .join(' | ');

    expect(referrers).toEqual(expect.arrayContaining(['request_logs']));
    new Set(referrers).forEach((table) => expect(plan).not.toContain(`SCAN ${table}`));
  });

  it('lists timeline entries for an item, newest first', () => {
    openLog('req-1');
    openLog('req-2');
    addEntry('timeline', 'req-1', 1);
    addEntry('timeline', 'req-2', 2);

    const rows = execute('list_timeline_entries', { collection_uid: 'col-1', item_uid: 'item-1', limit: 10, offset: 0 });

    expect(rows.map((row: any) => row.requestUid)).toEqual(['req-2', 'req-1']);
  });

  it('restores runner_responses when a build without the request logs opens the database', () => {
    const dbPath = join(database.directory, 'rollback.db');
    new DB(dbPath, migrations).close();

    const older = new DB(dbPath, EARLIER_MIGRATIONS);
    const tables = tableNames(older);
    older.close();

    expect(tables).toContain('runner_responses');
    NEW_TABLES.forEach((table) => expect(tables).not.toContain(table));
  });
});
