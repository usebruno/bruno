import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { appliedSequences, createTestDatabase, tableNames, type TestDatabase } from '../utils';
import { migrations } from '../../src/generated/node/migrations';

const { DB } = require('../../src/node/db');

const GH_TABLES = ['gh_cache_accounts', 'gh_collections', 'gh_manifest_names', 'gh_repositories', 'gh_search_results', 'gh_searches'];
const GITHUB_DISCOVERY_MIGRATION = 9;
const migrationsUpTo = (sequence: number) => migrations.filter((migration) => migration.sequence <= sequence);
const ghTables = (db: any): string[] => tableNames(db).filter((table) => table.startsWith('gh_'));

const TOKEN_HASH = 'a'.repeat(64);
const BLOB_SHA = 'b'.repeat(40);
const SEARCH_KEY = 'c'.repeat(16);

const seed = (raw: any) => {
  raw.prepare(`INSERT INTO gh_cache_accounts (id, api_host, github_user_id, username, token_hash) VALUES (1, 'api.github.com', 42, 'octocat', ?)`).run(TOKEN_HASH);
  const searchId = raw
    .prepare(`INSERT INTO gh_searches (gh_cache_account_id, search_key, search_type, page_result_count, has_more_pages, is_incomplete) VALUES (1, ?, 'code', 2, ?, ?) RETURNING id`)
    .get(SEARCH_KEY, true, false).id;
  const repositoryId = raw
    .prepare(`INSERT INTO gh_repositories (gh_cache_account_id, github_id, owner_username, repo_name, visibility, is_private) VALUES (1, 1001, 'Acme', 'API', 'public', ?) RETURNING id`)
    .get(false).id;
  const nameId = raw
    .prepare(`INSERT INTO gh_manifest_names (gh_cache_account_id, manifest_blob_sha) VALUES (1, ?) RETURNING id`)
    .get(BLOB_SHA).id;
  const collectionId = raw
    .prepare(`INSERT INTO gh_collections (gh_repository_id, gh_manifest_name_id, folder_path, manifest_path, manifest_format) VALUES (?, ?, 'api', 'api/bruno.json', 'bruno') RETURNING id`)
    .get(repositoryId, nameId).id;
  raw.prepare(`INSERT INTO gh_search_results (gh_search_id, position, gh_repository_id) VALUES (?, 0, ?)`).run(searchId, repositoryId);
  raw.prepare(`INSERT INTO gh_search_results (gh_search_id, position, gh_collection_id) VALUES (?, 1, ?)`).run(searchId, collectionId);
  return { searchId, repositoryId, nameId, collectionId };
};

const count = (raw: any, table: string): number => raw.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get().count;

describe('github discovery tables', () => {
  let database: TestDatabase;
  let db: any;

  beforeEach(() => {
    database = createTestDatabase();
    db = (database.db as any)._db;
  });

  afterEach(() => {
    database.cleanup();
  });

  it('creates the gh_ tables, all empty', () => {
    expect(ghTables(database.db)).toEqual(GH_TABLES);
    GH_TABLES.forEach((table) => expect(count(db, table)).toBe(0));
    expect(appliedSequences(database.db)).toContain(GITHUB_DISCOVERY_MIGRATION);
  });

  describe('foreign keys', () => {
    it('clears every gh_ table when the account row is deleted', () => {
      seed(db);
      db.prepare('DELETE FROM gh_cache_accounts').run();

      GH_TABLES.forEach((table) => expect(count(db, table)).toBe(0));
    });

    it('removes a repository with its collections and search results, keeping the search and the name', () => {
      const { repositoryId } = seed(db);
      db.prepare('DELETE FROM gh_repositories WHERE id = ?').run(repositoryId);

      expect(count(db, 'gh_collections')).toBe(0);
      expect(count(db, 'gh_search_results')).toBe(0);
      expect(count(db, 'gh_searches')).toBe(1);
      expect(count(db, 'gh_manifest_names')).toBe(1);
    });

    it('removes a search with its results only', () => {
      const { searchId } = seed(db);
      db.prepare('DELETE FROM gh_searches WHERE id = ?').run(searchId);

      expect(count(db, 'gh_search_results')).toBe(0);
      expect(count(db, 'gh_repositories')).toBe(1);
      expect(count(db, 'gh_collections')).toBe(1);
    });

    it('keeps a collection and clears its link when its manifest name is deleted', () => {
      const { nameId, collectionId } = seed(db);
      db.prepare('DELETE FROM gh_manifest_names WHERE id = ?').run(nameId);

      expect(db.prepare('SELECT gh_manifest_name_id FROM gh_collections WHERE id = ?').get(collectionId).gh_manifest_name_id).toBeNull();
    });

    it.each([
      ['gh_searches', 'gh_cache_account_id', 'gh_cache_accounts'],
      ['gh_repositories', 'gh_cache_account_id', 'gh_cache_accounts'],
      ['gh_manifest_names', 'gh_cache_account_id', 'gh_cache_accounts'],
      ['gh_collections', 'gh_repository_id', 'gh_repositories'],
      ['gh_collections', 'gh_manifest_name_id', 'gh_manifest_names'],
      ['gh_search_results', 'gh_search_id', 'gh_searches'],
      ['gh_search_results', 'gh_repository_id', 'gh_repositories'],
      ['gh_search_results', 'gh_collection_id', 'gh_collections']
    ])('points %s.%s at %s.id', (table, column, parent) => {
      const keys = db.prepare(`PRAGMA foreign_key_list(${table})`).all();

      expect(keys).toContainEqual(expect.objectContaining({ from: column, table: parent, to: 'id' }));
    });

    it('refuses a row that points at a missing parent', () => {
      expect(() =>
        db.prepare(`INSERT INTO gh_searches (gh_cache_account_id, search_key, search_type, page_result_count, has_more_pages, is_incomplete) VALUES (1, ?, 'code', 0, 0, 0)`).run(SEARCH_KEY)
      ).toThrow(/FOREIGN KEY constraint failed/);
    });
  });

  describe('checks', () => {
    beforeEach(() => {
      seed(db);
    });

    it.each([
      ['a raw token instead of a sha256 hash', `UPDATE gh_cache_accounts SET token_hash = 'ghp_${'x'.repeat(60)}'`],
      ['an uppercase hash', `UPDATE gh_cache_accounts SET token_hash = '${'A'.repeat(64)}'`],
      ['a second account row', `INSERT INTO gh_cache_accounts (id, api_host, github_user_id, username, token_hash) VALUES (2, 'h', 1, 'u', '${TOKEN_HASH}')`],
      ['a search key that is not 16 hex characters', `UPDATE gh_searches SET search_key = 'not-a-key'`],
      ['an unknown search type', `UPDATE gh_searches SET search_type = 'users'`],
      ['a boolean that is not 0 or 1', 'UPDATE gh_searches SET has_more_pages = 2'],
      ['a negative result count', 'UPDATE gh_searches SET page_result_count = -1'],
      ['an unknown visibility', `UPDATE gh_repositories SET visibility = 'secret'`],
      ['a public repository marked private', `UPDATE gh_repositories SET is_private = 1`],
      ['an unknown manifest format', `UPDATE gh_collections SET manifest_format = 'postman'`],
      ['a blob sha that is not 40 hex characters', `UPDATE gh_manifest_names SET manifest_blob_sha = 'abc'`],
      ['an unread name with a value', `UPDATE gh_manifest_names SET collection_name = 'Orders'`],
      ['a result pointing at both a repository and a collection', 'UPDATE gh_search_results SET gh_collection_id = (SELECT id FROM gh_collections) WHERE position = 0'],
      ['a result pointing at neither', 'UPDATE gh_search_results SET gh_repository_id = NULL WHERE position = 0'],
      ['two results at one position', 'UPDATE gh_search_results SET position = 0 WHERE position = 1'],
      ['two collections in one repository folder', `INSERT INTO gh_collections (gh_repository_id, folder_path, manifest_path, manifest_format) SELECT gh_repository_id, folder_path, 'x', 'bruno' FROM gh_collections`]
    ])('refuses %s', (_label, sql) => {
      expect(() => db.exec(sql)).toThrow(/constraint failed/);
    });

    it('allows a private repository whose visibility GitHub did not send', () => {
      expect(() => db.exec(`UPDATE gh_repositories SET visibility = NULL, is_private = 1`)).not.toThrow();
    });

    it('stores booleans written as true and false as 1 and 0', () => {
      const row = db.prepare('SELECT has_more_pages, is_incomplete FROM gh_searches').get();
      expect(row).toEqual({ has_more_pages: 1, is_incomplete: 0 });
    });
  });

  it('builds full_name from the owner and repo name and finds it in any case through its index', () => {
    seed(db);
    const sql = `SELECT id FROM gh_repositories WHERE full_name = ? COLLATE NOCASE`;

    expect(db.prepare('SELECT full_name FROM gh_repositories').get().full_name).toBe('Acme/API');
    expect(db.prepare(sql).get('acme/api')).toBeDefined();
    expect(
      db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all('acme/api').map((row: { detail: string }) => row.detail).join(' ')
    ).toContain('idx_gh_repositories_full_name');
  });

  it.each([
    ['gh_searches', 'page_result_count'],
    ['gh_searches', 'has_more_pages'],
    ['gh_repositories', 'full_name'],
    ['gh_manifest_names', 'collection_name'],
    ['gh_collections', 'folder_path'],
    ['gh_collections', 'manifest_format'],
    ['gh_collections', 'request_count'],
    ['gh_search_results', 'position']
  ])('keeps the computed note on %s.%s in the stored schema', (table, column) => {
    const { sql } = db.prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?`).get(table);

    expect(sql).toMatch(new RegExp(`^\\s*${column}\\s.*-- computed: \\S`, 'm'));
  });

  it('stamps created_at and updated_at in epoch milliseconds', () => {
    const before = Date.now();
    seed(db);
    const { created_at: createdAt, updated_at: updatedAt } = db.prepare('SELECT created_at, updated_at FROM gh_repositories').get();

    expect(createdAt).toBeGreaterThanOrEqual(before - 1000);
    expect(createdAt).toBeLessThanOrEqual(Date.now() + 1000);
    expect(updatedAt).toBe(createdAt);
  });

  describe('when an older build opens the database', () => {
    const reopenWith = (sequence: number, before: (raw: any) => void = () => {}) => {
      const dbPath = join(database.directory, 'rollback.db');
      const full = new DB(dbPath, migrations);
      before(full._db);
      full.close();
      return { dbPath, older: new DB(dbPath, migrationsUpTo(sequence)) };
    };

    it('leaves no gh_ tables for a build without 0000009', () => {
      const { older } = reopenWith(GITHUB_DISCOVERY_MIGRATION - 1);

      expect(ghTables(older)).toEqual([]);
      expect(appliedSequences(older)).not.toContain(GITHUB_DISCOVERY_MIGRATION);
      older.close();
    });

    it('leaves no dropped repository names readable in the file', () => {
      const { dbPath, older } = reopenWith(GITHUB_DISCOVERY_MIGRATION - 1, (raw) => {
        raw.prepare(`INSERT INTO gh_cache_accounts (id, api_host, github_user_id, username, token_hash) VALUES (1, 'h', 1, 'u', ?)`).run(TOKEN_HASH);
        const insert = raw.prepare(`INSERT INTO gh_repositories (gh_cache_account_id, github_id, owner_username, repo_name, is_private) VALUES (1, ?, 'acme', ?, 1)`);
        for (let i = 0; i < 200; i++) insert.run(i, `secret-repo-${i}`);
      });
      older.close();

      expect(readFileSync(dbPath).toString('latin1')).not.toContain('secret-repo-');
    });
  });
});
