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

  const addEntry = (table: 'timeline' | 'network' | 'runner' | 'history', requestUid: string, createdAt = 1, collectionUid = 'col-1') =>
    execute(`insert_${table}_entry`, {
      request_log_id: logId(requestUid),
      workspace_uid: 'ws-1',
      collection_uid: collectionUid,
      item_uid: 'item-1',
      ...(table === 'history' ? { item_name: 'Get user', item_path: '["Users API","users"]' } : {}),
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

  it.each([
    ['a workspace\'s history, newest first', 'SELECT id FROM history_entries WHERE workspace_uid = ? ORDER BY created_at DESC, id DESC LIMIT 10', ['ws-1']],
    ['a workspace\'s history to clear', 'DELETE FROM history_entries WHERE workspace_uid = ?', ['ws-1']]
  ])('reads %s through the history index', (_, sql, params) => {
    const plan = (database.db as any)._db
      .prepare(`EXPLAIN QUERY PLAN ${sql}`)
      .all(...params)
      .map((row: { detail: string }) => row.detail)
      .join(' | ');

    expect(plan).toMatch(/USING (COVERING )?INDEX history_entries_workspace_idx/);
    expect(plan).not.toContain('SCAN history_entries');
    expect(plan).not.toContain('TEMP B-TREE');
  });

  it('lists the network requests of the enabled methods, newest first, counting a missing method as GET', () => {
    openLog('get-1');
    openLog('post-1', 'http', { request_method: 'post' });
    openLog('blank-1', 'http', { request_method: '' });
    openLog('none-1', 'http', { request_method: null });
    ['get-1', 'post-1', 'blank-1', 'none-1'].forEach((requestUid, index) => addEntry('network', requestUid, index + 1));
    const list = (methods: string[], limit = 10, offset = 0) =>
      execute('list_network_entries', { methods: JSON.stringify(methods), limit, offset }).map((row: any) => row.requestUid);

    expect(list(['GET'])).toEqual(['none-1', 'blank-1', 'get-1']);
    expect(list(['POST'])).toEqual(['post-1']);
    expect(list(['GET'], 1, 1)).toEqual(['blank-1']);
    expect(list([])).toEqual([]);
  });

  it('reads one timeline entry of the item, and nothing for another item', () => {
    openLog('req-1');
    addEntry('timeline', 'req-1', 5);

    expect(execute('get_timeline_entry', { collection_uid: 'col-1', item_uid: 'item-1', request_uid: 'req-1' })).toMatchObject({ requestUid: 'req-1', createdAt: 5 });
    expect(execute('get_timeline_entry', { collection_uid: 'col-1', item_uid: 'item-2', request_uid: 'req-1' })).toBeUndefined();
  });

  it('reads one network entry only when its method is enabled', () => {
    openLog('post-1', 'http', { request_method: 'post' });
    addEntry('network', 'post-1', 5);
    const get = (methods: string[]) => execute('get_network_entry', { methods: JSON.stringify(methods), request_uid: 'post-1' });

    expect(get(['POST'])).toMatchObject({ requestUid: 'post-1', createdAt: 5 });
    expect(get(['GET'])).toBeUndefined();
  });

  const NO_FILTERS = { search: null, methods: '[]', protocols: '[]', statuses: '[]', collection_uids: '[]', created_from: null, created_to: null };
  const NEWEST = { before_created_at: Number.MAX_SAFE_INTEGER, before_entry_id: Number.MAX_SAFE_INTEGER };

  describe('history entries', () => {
    const WORKSPACE = { workspace_uid: 'ws-1', ...NO_FILTERS };

    beforeEach(() => {
      ['old-1', 'new-1', 'other-collection', 'other-workspace'].forEach((requestUid) => openLog(requestUid));
      addEntry('history', 'old-1', 1);
      addEntry('history', 'new-1', 2);
      addEntry('history', 'other-collection', 3, 'col-2');
      execute('insert_history_entry', {
        request_log_id: logId('other-workspace'),
        workspace_uid: 'ws-2',
        collection_uid: 'col-1',
        item_uid: 'item-1',
        item_name: null,
        item_path: null,
        created_at: 4
      });
    });

    it('lists the history of every collection in the workspace, newest first', () => {
      const rows = execute('list_history_entries', { ...WORKSPACE, ...NEWEST, limit: 10 });

      expect(rows.map((row: any) => [row.requestUid, row.collectionUid])).toEqual([['other-collection', 'col-2'], ['new-1', 'col-1'], ['old-1', 'col-1']]);
      expect(rows[1]).toMatchObject({ itemUid: 'item-1', itemName: 'Get user', itemPath: '["Users API","users"]', method: 'GET', createdAt: 2 });
    });

    it('reads one entry of the workspace, and nothing from another workspace', () => {
      expect(execute('get_history_entry', { ...WORKSPACE, request_uid: 'other-collection' })).toMatchObject({ requestUid: 'other-collection', collectionUid: 'col-2' });
      expect(execute('get_history_entry', { ...WORKSPACE, request_uid: 'other-workspace' })).toBeUndefined();
    });

    it('clears one workspace and returns the logs it listed', () => {
      const removed = execute('delete_workspace_history_entries', { workspace_uid: 'ws-1' }).map((row: any) => row.requestLogId);

      expect(removed.sort()).toEqual([logId('old-1'), logId('new-1'), logId('other-collection')].sort());
      expect(execute('list_history_entries', { workspace_uid: 'ws-2', ...NO_FILTERS, ...NEWEST, limit: 10 })).toHaveLength(1);
    });

    it('pages older entries from a cursor, ordering ties by entry id', () => {
      openLog('tie-1');
      addEntry('history', 'tie-1', 2);
      const rows = (cursor: Record<string, unknown>, limit = 10) =>
        execute('list_history_entries', { ...WORKSPACE, ...cursor, limit }).map((row: any) => [row.requestUid, row.createdAt]);

      const first = execute('list_history_entries', { ...WORKSPACE, ...NEWEST, limit: 2 });
      expect(first.map((row: any) => row.requestUid)).toEqual(['other-collection', 'tie-1']);

      const last = first[1] as any;
      expect(rows({ before_created_at: last.createdAt, before_entry_id: last.entryId })).toEqual([['new-1', 2], ['old-1', 1]]);
    });

    it('pages newer entries from a cursor, oldest first', () => {
      const oldest = execute('list_history_entries', { ...WORKSPACE, ...NEWEST, limit: 10 }).at(-1) as any;

      const rows = execute('list_newer_history_entries', { ...WORKSPACE, after_created_at: oldest.createdAt, after_entry_id: oldest.entryId, limit: 2 });

      expect(rows.map((row: any) => row.requestUid)).toEqual(['new-1', 'other-collection']);
    });

    it('applies the filters to newer pages', () => {
      const rows = execute('list_newer_history_entries', { ...WORKSPACE, collection_uids: '["col-2"]', after_created_at: 0, after_entry_id: 0, limit: 10 });

      expect(rows.map((row: any) => row.requestUid)).toEqual(['other-collection']);
    });
  });

  describe('history filters', () => {
    const ENTRIES = [
      { uid: 'get-users', method: 'GET', url: 'https://api.example.com/users', protocol: 'http', status: 200, collection: 'col-1', name: 'List users', at: 10 },
      { uid: 'post-order', method: 'POST', url: 'https://api.example.com/orders', protocol: 'http', status: 201, collection: 'col-2', name: 'Create order', at: 20 },
      { uid: 'gql', method: 'POST', url: 'https://api.example.com/graphql', protocol: 'graphql', status: 500, collection: 'col-1', name: 'Query 50%_off', at: 30 },
      { uid: 'ws-err', method: 'WS', url: 'wss://ws.example.com', protocol: 'ws', status: null, collection: 'col-2', name: 'Chat', at: 40 },
      { uid: 'blank-method', method: '', url: 'https://api.example.com/health', protocol: 'http', status: 404, collection: 'col-1', name: 'Health', at: 50 }
    ];

    beforeEach(() => {
      for (const entry of ENTRIES) {
        openLog(entry.uid, entry.protocol, { request_method: entry.method, request_url: entry.url });
        execute('update_request_log', { request_uid: entry.uid, response_status: entry.status, updated_at: entry.at });
        execute('insert_history_entry', {
          request_log_id: logId(entry.uid),
          workspace_uid: 'ws-1',
          collection_uid: entry.collection,
          item_uid: `item-${entry.uid}`,
          item_name: entry.name,
          item_path: null,
          created_at: entry.at
        });
      }
    });

    const list = (filters: Record<string, unknown>) =>
      execute('list_history_entries', { workspace_uid: 'ws-1', ...NO_FILTERS, ...filters, ...NEWEST, limit: 10 }).map((row: any) => row.requestUid);

    it.each([
      ['nothing', {}, ['blank-method', 'ws-err', 'gql', 'post-order', 'get-users']],
      ['a url', { search: '%orders%' }, ['post-order']],
      ['a request name, ignoring case', { search: '%chat%' }, ['ws-err']],
      ['a literal % and _', { search: '%50\\%\\_%' }, ['gql']],
      ['methods, counting a blank method as GET', { methods: '["GET"]' }, ['blank-method', 'get-users']],
      ['protocols', { protocols: '["graphql","ws"]' }, ['ws-err', 'gql']],
      ['a status class', { statuses: '["2xx"]' }, ['post-order', 'get-users']],
      ['several status classes', { statuses: '["4xx","5xx"]' }, ['blank-method', 'gql']],
      ['no status', { statuses: '["none"]' }, ['ws-err']],
      ['collections', { collection_uids: '["col-2"]' }, ['ws-err', 'post-order']],
      ['a date range, from inclusive and to exclusive', { created_from: 20, created_to: 40 }, ['gql', 'post-order']],
      ['several filters at once', { protocols: '["http"]', statuses: '["2xx"]', collection_uids: '["col-1"]' }, ['get-users']]
    ])('filters by %s', (_label, filters, expected) => {
      expect(list(filters)).toEqual(expected);
    });

    it('returns the protocol of each entry', () => {
      const rows = execute('list_history_entries', { workspace_uid: 'ws-1', ...NO_FILTERS, protocols: '["graphql"]', ...NEWEST, limit: 10 });

      expect(rows[0]).toMatchObject({ requestUid: 'gql', protocol: 'graphql', status: 500 });
    });

    it('reads an entry only when it matches the filters', () => {
      const get = (filters: Record<string, unknown>) => execute('get_history_entry', { workspace_uid: 'ws-1', ...NO_FILTERS, ...filters, request_uid: 'gql' });

      expect(get({ statuses: '["5xx"]' })).toMatchObject({ requestUid: 'gql' });
      expect(get({ statuses: '["2xx"]' })).toBeUndefined();
      expect(get({ search: '%orders%' })).toBeUndefined();
    });

    const planOf = (name: string, params: Record<string, unknown>) => {
      const { sql } = statements.find((statement) => statement.name === name)!;
      return (database.db as any)._db
        .prepare(`EXPLAIN QUERY PLAN ${sql}`)
        .all({ workspace_uid: 'ws-1', ...NO_FILTERS, statuses: '["2xx"]', limit: 10, ...params })
        .map((row: { detail: string }) => row.detail)
        .join(' | ');
    };

    it.each([
      ['list_history_entries', { before_created_at: 3, before_entry_id: 3 }, '<'],
      ['list_newer_history_entries', { after_created_at: 1, after_entry_id: 1 }, '>']
    ])('seeks %s through the history index from its cursor without sorting', (name, cursor, comparison) => {
      const plan = planOf(name, cursor);

      expect(plan).toMatch(new RegExp(`USING (COVERING )?INDEX history_entries_workspace_idx \\(workspace_uid=\\? AND created_at${comparison}\\?\\)`));
      expect(plan).not.toContain('TEMP B-TREE');
    });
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
      expect(rows[0]).toEqual({ requestUid: 'run-1', tests: null, assertions: '[{"status":"fail"}]' });
    });

    it('reads one request of the run, and nothing for a request outside it', () => {
      openLog('run-1');
      openLog('single-1');
      addRunnerEntry('run-1');
      addEntry('timeline', 'single-1');

      expect(execute('get_runner_entry', { ...RUN, request_uid: 'run-1' })).toEqual({ requestUid: 'run-1', tests: null, assertions: null });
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

  describe('history entry item snapshot', () => {
    const HISTORY_SNAPSHOT_MIGRATION = 10;
    const historyColumns = (db: any) => db._db.prepare('PRAGMA table_info(history_entries)').all().map((column: { name: string }) => column.name);

    it('stores the item name and path beside the item uid', () => {
      const columns = historyColumns(database.db);

      expect(columns).toEqual(expect.arrayContaining(['item_uid', 'item_name', 'item_path']));
    });

    it('rejects an item path that is not JSON', () => {
      openLog('req-1');

      expect(() => execute('insert_history_entry', {
        request_log_id: logId('req-1'),
        workspace_uid: 'ws-1',
        collection_uid: 'col-1',
        item_uid: 'item-1',
        item_name: 'Get user',
        item_path: 'Users API/users',
        created_at: 1
      })).toThrow(/CHECK constraint failed/);
    });

    it('drops the item name and path when a build without the snapshot opens the database', () => {
      const dbPath = join(database.directory, 'rollback.db');
      new DB(dbPath, migrations).close();

      const older = new DB(dbPath, migrations.filter((migration: { sequence: number }) => migration.sequence < HISTORY_SNAPSHOT_MIGRATION));
      const columns = historyColumns(older);
      older.close();

      expect(columns).toContain('item_uid');
      expect(columns).not.toContain('item_name');
      expect(columns).not.toContain('item_path');
    });

    it('swaps the history index back when a build without it opens the database', () => {
      const dbPath = join(database.directory, 'rollback.db');
      new DB(dbPath, migrations).close();

      const older = new DB(dbPath, migrations.filter((migration: { sequence: number }) => migration.sequence < HISTORY_SNAPSHOT_MIGRATION));
      const indexes = (older as any)._db.prepare(`SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'history_entries'`).all().map((row: { name: string }) => row.name);
      older.close();

      expect(indexes).toContain('history_entries_collection_idx');
      expect(indexes).not.toContain('history_entries_workspace_idx');
    });
  });
});
