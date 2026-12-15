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

  it('stores the environments of a request log as JSON', () => {
    openLog('req-1', 'http', {
      collection_environment: JSON.stringify({ uid: 'env-1', name: 'Staging', color: '#f59e0b' }),
      global_environment: null
    });

    expect(execute('get_request_log', { request_uid: 'req-1' })).toMatchObject({
      collectionEnvironment: '{"uid":"env-1","name":"Staging","color":"#f59e0b"}',
      globalEnvironment: null
    });
  });

  it.each(['collection_environment', 'global_environment'])('rejects a %s that is not JSON', (column) => {
    expect(() => openLog('req-1', 'http', { [column]: 'Staging' })).toThrow(/CHECK constraint failed/);
    expect(logUids()).toEqual([]);
  });

  it('returns the id of a new request log and nothing for one already open', () => {
    const first = openLog('req-1');

    expect(first.id).toEqual(expect.any(Number));
    expect(openLog('req-1')).toBeUndefined();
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

  it('summarises one request log with its tests and assertions', () => {
    openLog('req-1');
    execute('update_request_log', { request_uid: 'req-1', response_status: 200, tests: '[{"status":"pass"}]', updated_at: 2 });

    expect(execute('get_request_log_summary', { request_uid: 'req-1' })).toMatchObject({
      requestUid: 'req-1',
      method: 'GET',
      status: 200,
      tests: '[{"status":"pass"}]',
      assertions: null
    });
    expect(execute('get_request_log_summary', { request_uid: 'missing' })).toBeUndefined();
  });

  describe('runner entries', () => {
    const RUN = { workspace_uid: 'ws-1', collection_uid: 'col-1', iteration_index: 0 };
    const addRunnerEntry = (requestUid: string, entry: Record<string, unknown> = {}) =>
      execute('insert_runner_entry', {
        request_log_id: logId(requestUid),
        item_uid: `item-${requestUid}`,
        created_at: 1,
        ...RUN,
        ...entry
      });

    it('lists the requests of one run, oldest first, with their results', () => {
      ['run-2', 'run-1', 'other-iteration', 'other-workspace', 'other-collection'].forEach((uid) => openLog(uid));
      addRunnerEntry('run-2', { created_at: 2 });
      addRunnerEntry('run-1', { created_at: 1 });
      addRunnerEntry('other-iteration', { iteration_index: 1 });
      addRunnerEntry('other-workspace', { workspace_uid: 'ws-2' });
      addRunnerEntry('other-collection', { collection_uid: 'col-2' });
      execute('update_request_log', { request_uid: 'run-1', assertions: '[{"status":"fail"}]', updated_at: 2 });

      const rows = execute('list_runner_entries', { ...RUN, limit: 10, offset: 0 });

      expect(rows.map((row: any) => row.requestUid)).toEqual(['run-1', 'run-2']);
      expect(rows[0]).toMatchObject({ itemUid: 'item-run-1', assertions: '[{"status":"fail"}]', tests: null });
    });

    it('reads one request of the run, and nothing for a request outside it', () => {
      openLog('run-1');
      openLog('single-1');
      addRunnerEntry('run-1');
      addEntry('timeline', 'single-1');

      expect(execute('get_runner_entry', { ...RUN, request_uid: 'run-1' })).toMatchObject({ requestUid: 'run-1', itemUid: 'item-run-1' });
      expect(execute('get_runner_entry', { ...RUN, request_uid: 'single-1' })).toBeUndefined();
      expect(execute('get_runner_entry', { ...RUN, collection_uid: 'col-2', request_uid: 'run-1' })).toBeUndefined();
    });

    it('lists a run through the collection index instead of scanning runner_entries', () => {
      const { sql } = statements.find((statement) => statement.name === 'list_runner_entries')!;
      const plan = (database.db as any)._db
        .prepare(`EXPLAIN QUERY PLAN ${sql}`)
        .all({ ...RUN, limit: 10, offset: 0 })
        .map((row: { detail: string }) => row.detail)
        .join(' ');

      expect(plan).toContain('runner_entries_collection_idx');
      expect(plan).not.toContain('SCAN runner_entries');
    });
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
