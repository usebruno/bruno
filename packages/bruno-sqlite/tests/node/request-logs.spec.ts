import { join } from 'node:path';
import { createTestDatabase, tableNames, type TestDatabase } from '../utils';
import { migrations } from '../../src/generated/node/migrations';

const { DB } = require('../../src/node/db');

const REQUEST_LOGS_MIGRATION = 7;
const EARLIER_MIGRATIONS = migrations.filter((migration: { sequence: number }) => migration.sequence < REQUEST_LOGS_MIGRATION);
const NEW_TABLES = ['history_entries', 'network_entries', 'request_log_messages', 'request_logs', 'runner_entries', 'timeline_entries'];

describe('request logs', () => {
  let database: TestDatabase;
  let execute: (name: string, params?: Record<string, unknown>) => any;

  const openLog = (requestUid: string, protocol = 'http') =>
    execute('insert_request_log', { request_uid: requestUid, protocol, request_method: 'GET', request_url: 'https://example.com', created_at: 1 });

  const addEntry = (table: 'timeline' | 'network' | 'runner', requestUid: string) =>
    execute(`insert_${table}_entry`, {
      request_uid: requestUid,
      workspace_uid: 'ws-1',
      collection_uid: 'col-1',
      item_uid: 'item-1',
      ...(table === 'runner' ? { iteration_index: 0 } : {}),
      created_at: 1
    });

  const addMessage = (requestUid: string, direction = 'sent') =>
    execute('insert_request_log_message', { request_uid: requestUid, direction, size: 2, body_file_id: null, created_at: 1 });

  const logUids = () => (database.db as any)._db.prepare('SELECT request_uid FROM request_logs ORDER BY request_uid').all().map((row: any) => row.request_uid);

  beforeEach(() => {
    database = createTestDatabase();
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

  it('numbers messages per request log', () => {
    openLog('req-1');
    openLog('req-2');

    expect(addMessage('req-1').sequence).toBe(1);
    expect(addMessage('req-1', 'received').sequence).toBe(2);
    expect(addMessage('req-2').sequence).toBe(1);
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
      .prepare(`INSERT INTO history_entries (request_uid, workspace_uid, collection_uid, item_uid, created_at, updated_at) VALUES ('history-only', 'ws-1', 'col-1', 'item-1', 1, 1)`)
      .run();

    execute('delete_unreferenced_request_logs');

    expect(logUids()).toEqual(['history-only', 'network-only', 'runner-only', 'timeline-only']);
  });

  it('sweeps the messages of unreferenced request logs', () => {
    openLog('kept');
    openLog('orphan');
    addEntry('network', 'kept');
    addMessage('kept');
    addMessage('orphan');
    addMessage('orphan');

    expect(execute('delete_unreferenced_request_log_messages')).toHaveLength(2);
    expect(execute('list_request_log_messages', { request_uid: 'kept', limit: 10, offset: 0 })).toHaveLength(1);
  });

  it('lists timeline entries for an item, newest first', () => {
    openLog('req-1');
    openLog('req-2');
    execute('insert_timeline_entry', { request_uid: 'req-1', workspace_uid: 'ws-1', collection_uid: 'col-1', item_uid: 'item-1', created_at: 1 });
    execute('insert_timeline_entry', { request_uid: 'req-2', workspace_uid: 'ws-1', collection_uid: 'col-1', item_uid: 'item-1', created_at: 2 });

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
