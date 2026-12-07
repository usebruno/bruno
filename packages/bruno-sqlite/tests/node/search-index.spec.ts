import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createDatabase } from '../../src/node/index';

type Statements = ReturnType<typeof createDatabase>['statements'];

describe('search_index statements', () => {
  let dir: string;
  let db: ReturnType<typeof createDatabase>['db'];
  let statements: Statements;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bruno-si-'));
    ({ db, statements } = createDatabase(path.join(dir, 'bruno.db')));
  });

  afterEach(() => {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const upsertRequest = (entry: { collection_path: string; collection_name: string; request_path: string; [key: string]: unknown }) =>
    statements.execute('search_index_upsert_entry', {
      folder_path: null,
      folder_name: null,
      request_name: entry.request_path,
      request_type: 'GET',
      request_url: '/x',
      request_protocol: 'http-request',
      request_seq: 1,
      request_error: null,
      mtime: 1n,
      hash: `${entry.request_path}-hash`,
      ...entry
    }) as { changes: number };

  const count = (like: string, collectionPath: string) =>
    Number((statements.execute('search_index_count_requests_in_collection', { like, collection_path: collectionPath }) as { total: bigint }).total);

  it('does not replace a newer row with an older mtime', () => {
    const collectionPath = '/collections/demo';
    upsertRequest({ collection_path: collectionPath, collection_name: 'Demo', request_path: 'newer.bru', request_name: 'Newer', mtime: 200n });
    const stale = upsertRequest({ collection_path: collectionPath, collection_name: 'Demo', request_path: 'newer.bru', request_name: 'Stale', mtime: 100n });

    const rows = statements.execute('search_index_rows_for_collection', { collection_path: collectionPath }) as Array<{ requestName: string }>;
    expect(stale.changes).toBe(0);
    expect(rows[0].requestName).toBe('Newer');
  });

  it('replaces a row whose content changed even when the new mtime is older', () => {
    const collectionPath = '/collections/demo';
    upsertRequest({ collection_path: collectionPath, collection_name: 'Demo', request_path: 'restored.bru', request_name: 'Current', mtime: 200n, hash: 'h-new' });
    const restored = upsertRequest({ collection_path: collectionPath, collection_name: 'Demo', request_path: 'restored.bru', request_name: 'Restored', mtime: 100n, hash: 'h-old' });

    const rows = statements.execute('search_index_rows_for_collection', { collection_path: collectionPath }) as Array<{ requestName: string }>;
    expect(restored.changes).toBe(1);
    expect(rows[0].requestName).toBe('Restored');
  });

  it('reads only the requested request and folder rows, and touches the mtime only for the same hash', () => {
    const collectionPath = '/collections/demo';
    upsertRequest({ collection_path: collectionPath, collection_name: 'Demo', request_path: 'a.bru', mtime: 1n, hash: 'ha' });
    upsertRequest({ collection_path: collectionPath, collection_name: 'Demo', request_path: 'b.bru', mtime: 1n, hash: 'hb' });
    statements.execute('search_index_name_folder', {
      collection_path: collectionPath, folder_path: 'f', folder_name: 'F', collection_name: 'Demo', seq: 1, source_path: 'f/folder.bru', mtime: 1n, hash: 'hf'
    });

    const rows = statements.execute('search_index_rows_for_paths', { collection_path: collectionPath, paths: JSON.stringify(['a.bru', 'missing.bru']) }) as Array<{ requestPath: string }>;
    expect(rows.map((row) => row.requestPath)).toEqual(['a.bru']);
    const folders = statements.execute('search_index_folders_for_paths', { collection_path: collectionPath, paths: JSON.stringify(['f', 'a.bru']) }) as Array<{ folderPath: string }>;
    expect(folders.map((row) => row.folderPath)).toEqual(['f']);

    const wrongHash = statements.execute('search_index_touch', { collection_path: collectionPath, request_path: 'a.bru', mtime: 9n, hash: 'other' }) as { changes: number };
    const sameHash = statements.execute('search_index_touch', { collection_path: collectionPath, request_path: 'a.bru', mtime: 9n, hash: 'ha' }) as { changes: number };
    expect(wrongHash.changes).toBe(0);
    expect(sameHash.changes).toBe(1);

    const meta = statements.execute('search_index_entries_metadata_for_paths', {
      collection_path: collectionPath,
      paths: JSON.stringify(['a.bru', 'missing.bru'])
    }) as Array<{ requestPath: string; hash: string }>;
    expect(meta.map((row) => row.requestPath)).toEqual(['a.bru']);
    expect(meta[0].hash).toBe('ha');
  });

  // The count must equal the sidebar rows shown for request name/url and folder name matches
  it('counts requests whose name or url matches and folders whose name matches', () => {
    const collectionPath = '/collections/demo';
    upsertRequest({ collection_path: collectionPath, collection_name: 'Demo', request_path: 'a.bru', request_name: 'Get users' });
    upsertRequest({ collection_path: collectionPath, collection_name: 'Demo', request_path: 'b.bru', request_name: 'Ping', request_url: '/users' });
    statements.execute('search_index_name_folder', {
      collection_path: collectionPath,
      folder_path: 'accounts',
      folder_name: 'Users folder',
      collection_name: 'Demo',
      seq: 1,
      source_path: 'accounts/folder.bru',
      mtime: 1n,
      hash: 'folder-hash'
    });

    expect(count('%users%', collectionPath)).toBe(3);
  });

  it('does not count requests that only match on method, path or collection name', () => {
    const collectionPath = '/collections/widget-api';
    upsertRequest({ collection_path: collectionPath, collection_name: 'Widget API', request_path: 'getters/ping.bru', request_name: 'Ping', request_type: 'GET', request_url: '/ping' });

    expect(count('%get%', collectionPath)).toBe(0);
    expect(count('%widget%', collectionPath)).toBe(0);
  });

  it('treats escaped % and _ as literal characters', () => {
    const matchPath = '/collections/metrics';
    upsertRequest({ collection_path: matchPath, collection_name: 'Metrics', request_path: 'score.bru', request_url: '/api/100%_done' });
    upsertRequest({ collection_path: '/collections/other', collection_name: 'Other', request_path: 'wildcard.bru', request_url: '/api/100X_done' });

    expect(count('%100\\%\\_done%', matchPath)).toBe(1);
    expect(count('%100\\%\\_done%', '/collections/other')).toBe(0);
  });
});
