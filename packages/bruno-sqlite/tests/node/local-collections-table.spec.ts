import { join } from 'node:path';
import { appliedSequences, createTestDatabase, tableNames, type TestDatabase } from '../utils';
import { migrations } from '../../src/generated/node/migrations';

const { DB } = require('../../src/node/db');

const LOCAL_COLLECTIONS_MIGRATION = 10;
const UPDATED_AT_INDEX = 'idx_local_collections_updated_at';
const hasLocalCollections = (db: any): boolean => tableNames(db).includes('local_collections');

const payments = { path_normalized: '/work/payments', path: '/work/payments', name: 'Payments', modified_at: 1700000000000 };
const orders = { path_normalized: '/work/orders', path: '/work/orders', name: 'Orders', modified_at: 0 };

describe('local_collections table', () => {
  let database: TestDatabase;
  let raw: any;
  const execute = (name: string, params: Record<string, unknown> = {}): any => database.statements!.execute(name, params);
  const list = (maxRows = 10) => execute('list_local_collections', { max_rows: maxRows });
  const upsert = (row: Record<string, unknown>, now: number) => execute('upsert_local_collection', { ...row, now });
  const timesOf = (pathNormalized: string) =>
    raw.prepare('SELECT created_at, updated_at FROM local_collections WHERE path_normalized = ?').get(pathNormalized);
  const queryPlan = (sql: string, ...params: unknown[]) =>
    raw.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...params).map((row: { detail: string }) => row.detail).join(' ');

  beforeEach(() => {
    database = createTestDatabase();
    raw = (database.db as any)._db;
  });

  afterEach(() => {
    database.cleanup();
  });

  it('is created empty, with an index on updated_at', () => {
    expect(hasLocalCollections(database.db)).toBe(true);
    expect(appliedSequences(database.db)).toContain(LOCAL_COLLECTIONS_MIGRATION);
    expect(list()).toEqual([]);
    expect(raw.prepare(`SELECT name FROM sqlite_master WHERE type = 'index' AND name = ?`).get(UPDATED_AT_INDEX)).toBeDefined();
  });

  it('lists the rows in the order they were first stored, named as the scan names them', () => {
    upsert(payments, 10);
    upsert(orders, 10);

    expect(list()).toEqual([
      { path: '/work/payments', name: 'Payments', mtime: 1700000000000 },
      { path: '/work/orders', name: 'Orders', mtime: 0 }
    ]);
  });

  it('lists no more rows than asked for', () => {
    upsert(payments, 10);
    upsert(orders, 10);

    expect(list(1)).toEqual([expect.objectContaining({ path: '/work/payments' })]);
  });

  it('keeps one row per folder in its first place, keeping when it was created and updating the rest', () => {
    upsert(orders, 10);
    upsert(payments, 10);
    upsert({ ...orders, path: '/work/Orders', name: 'Orders API', modified_at: 5 }, 20);

    expect(list()).toEqual([
      { path: '/work/Orders', name: 'Orders API', mtime: 5 },
      { path: '/work/payments', name: 'Payments', mtime: 1700000000000 }
    ]);
    expect(timesOf('/work/orders')).toEqual({ created_at: 10, updated_at: 20 });
  });

  it('reads the newest update, or null when the table is empty', () => {
    expect(execute('get_newest_local_collection_update')).toEqual({ newestUpdate: null });

    upsert(payments, 10);
    upsert(orders, 30);

    expect(execute('get_newest_local_collection_update')).toEqual({ newestUpdate: 30 });
  });

  it('deletes the rows last updated before a time', () => {
    upsert(payments, 10);
    upsert(orders, 20);

    expect(execute('delete_local_collections_updated_before', { updated_before: 20 }).changes).toBe(1);
    expect(list()).toEqual([expect.objectContaining({ path: '/work/orders' })]);
  });

  it('finds the newest update and the rows updated before a time through the updated_at index', () => {
    expect(queryPlan('SELECT MAX(updated_at) AS newestUpdate FROM local_collections')).toContain(UPDATED_AT_INDEX);
    expect(queryPlan('DELETE FROM local_collections WHERE updated_at < ?', 20)).toContain(UPDATED_AT_INDEX);
  });

  it('renames one folder by its normalized path, updating when it changed', () => {
    upsert(payments, 10);

    expect(execute('update_local_collection_name', { path_normalized: '/work/payments', name: 'Billing', now: 40 }).changes).toBe(1);
    expect(list()).toEqual([{ path: '/work/payments', name: 'Billing', mtime: 1700000000000 }]);
    expect(timesOf('/work/payments')).toEqual({ created_at: 10, updated_at: 40 });
  });

  it('deletes one folder by its normalized path', () => {
    upsert(payments, 10);
    upsert(orders, 10);

    expect(execute('delete_local_collection', { path_normalized: '/work/orders' }).changes).toBe(1);
    expect(execute('delete_local_collection', { path_normalized: '/work/missing' }).changes).toBe(0);
    expect(list()).toEqual([expect.objectContaining({ path: '/work/payments' })]);
  });

  it('is dropped with its index for a build without 0000010', () => {
    const dbPath = join(database.directory, 'rollback.db');
    const full = new DB(dbPath, migrations);
    full._db.prepare(`INSERT INTO local_collections (path_normalized, path, name, modified_at, created_at, updated_at) VALUES ('/a', '/a', 'A', 0, 1, 1)`).run();
    full.close();

    const older = new DB(dbPath, migrations.filter((migration: { sequence: number }) => migration.sequence < LOCAL_COLLECTIONS_MIGRATION));

    expect(hasLocalCollections(older)).toBe(false);
    expect(older._db.prepare(`SELECT name FROM sqlite_master WHERE type = 'index' AND name = ?`).get(UPDATED_AT_INDEX)).toBeUndefined();
    expect(appliedSequences(older)).not.toContain(LOCAL_COLLECTIONS_MIGRATION);
    older.close();
  });
});
