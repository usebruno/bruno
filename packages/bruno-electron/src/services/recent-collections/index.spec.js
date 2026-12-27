const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

let mockUserData;

jest.mock('electron', () => ({
  app: { getPath: jest.fn(() => mockUserData) }
}));

jest.mock('../sqlite', () => ({ getStatements: jest.fn(), transaction: jest.fn() }));

const { createDatabase } = require('@usebruno/sqlite');
const { getStatements, transaction } = require('../sqlite');
const recentCollections = require('./index');

const DAY = 24 * 60 * 60 * 1000;
const YEAR = 365 * DAY;
const projectsFolder = path.resolve('/projects');
const orders = path.join(projectsFolder, 'orders');
const users = path.join(projectsFolder, 'users');
const payments = path.join(projectsFolder, 'payments');

const originalPlatform = Object.getOwnPropertyDescriptor(process, 'platform');

const onPlatform = (platform) => Object.defineProperty(process, 'platform', { value: platform });

describe('recent collections service', () => {
  let opened;

  const useDatabase = (database) => {
    getStatements.mockReturnValue(database.statements);
    transaction.mockImplementation((callback) => database.db._transaction(callback));
  };

  const storedRowCount = () => opened.db._db.prepare('SELECT COUNT(*) AS count FROM recent_collections').get().count;

  const pathsOf = (rows) => rows.map((row) => row.path);

  beforeEach(() => {
    jest.clearAllMocks();
    mockUserData = fs.mkdtempSync(path.join(os.tmpdir(), 'bruno-recents-'));
    opened = createDatabase(':memory:');
    useDatabase(opened);
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
    Object.defineProperty(process, 'platform', originalPlatform);
    opened.db.close();
    fs.rmSync(mockUserData, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  });

  it('lists nothing for a new profile', () => {
    expect(recentCollections.list()).toEqual([]);
  });

  it('puts the latest use on top and keeps one row per collection', () => {
    expect(recentCollections.recordOpened([{ path: orders, name: 'Orders API' }])).toBe(true);
    recentCollections.recordOpened([{ path: users, name: 'Users API' }]);
    recentCollections.recordOpened([{ path: orders, name: 'Orders API' }]);

    expect(recentCollections.list()).toEqual([
      { path: orders, name: 'Orders API', openedAt: expect.any(Number), removedAt: null },
      { path: users, name: 'Users API', openedAt: expect.any(Number), removedAt: null }
    ]);
    expect(storedRowCount()).toBe(2);
  });

  it('puts a batch on top in the order given, one millisecond apart, in one transaction', () => {
    expect(recentCollections.recordOpened([{ path: orders }, { path: users }, { path: payments }])).toBe(true);

    const rows = recentCollections.list();
    expect(pathsOf(rows)).toEqual([orders, users, payments]);
    expect(rows.map((row) => rows[0].openedAt - row.openedAt)).toEqual([0, 1, 2]);
    expect(transaction).toHaveBeenCalledTimes(1);
  });

  it('puts a new batch just above the newest row and keeps that row\'s time when the clock moves back', () => {
    recentCollections.recordOpened([{ path: orders }]);
    const [{ openedAt: ordersOpenedAt }] = recentCollections.list();
    const now = Date.now;
    jest.spyOn(Date, 'now').mockImplementation(() => now() - DAY);

    recentCollections.recordOpened([{ path: users }, { path: payments }]);
    Date.now.mockRestore();

    const rows = recentCollections.list();
    expect(pathsOf(rows)).toEqual([users, payments, orders]);
    expect(rows.map((row) => row.openedAt)).toEqual([ordersOpenedAt + 2, ordersOpenedAt + 1, ordersOpenedAt]);
  });

  it('keeps rows recorded after a row from a clock a year ahead above that row', () => {
    const now = Date.now;
    jest.spyOn(Date, 'now').mockImplementation(() => now() + YEAR);
    recentCollections.recordOpened([{ path: orders }]);
    Date.now.mockRestore();
    const [{ openedAt: ordersOpenedAt }] = recentCollections.list();

    recentCollections.recordOpened([{ path: users }]);
    recentCollections.recordOpened([{ path: payments }]);

    const rows = recentCollections.list();
    expect(pathsOf(rows)).toEqual([payments, users, orders]);
    expect(rows.map((row) => row.openedAt)).toEqual([ordersOpenedAt + 2, ordersOpenedAt + 1, ordersOpenedAt]);
  });

  it('lists a later record above a row stamped at the latest time a date can hold', () => {
    jest.spyOn(Date, 'now').mockReturnValueOnce(8.64e15);
    recentCollections.recordOpened([{ path: orders, name: 'Orders API' }]);

    recentCollections.recordOpened([{ path: users }]);

    const rows = recentCollections.list();
    expect(pathsOf(rows)).toEqual([users, orders]);
    expect(rows.map((row) => row.openedAt)).toEqual([8.64e15 + 1, 8.64e15]);
  });

  it('stores each row with an integer id and its normalized path', () => {
    onPlatform('win32');

    recentCollections.recordOpened([{ path: 'C:\\Users\\Me\\API' }]);

    const row = opened.db._db.prepare('SELECT id, path_normalized, path FROM recent_collections').get();
    expect(row).toEqual({ id: 1, path_normalized: 'c:\\users\\me\\api', path: 'C:\\Users\\Me\\API' });
  });

  it('lists a removed collection by its removed time, keeping when it was opened', () => {
    jest.spyOn(Date, 'now').mockReturnValueOnce(10).mockReturnValueOnce(20).mockReturnValueOnce(30);
    recentCollections.recordOpened([{ path: orders, name: 'Orders API' }]);
    recentCollections.recordOpened([{ path: users, name: 'Users API' }]);

    expect(recentCollections.recordRemoved([{ path: orders }])).toBe(true);

    expect(recentCollections.list()).toEqual([
      { path: orders, name: 'Orders API', openedAt: 10, removedAt: 30 },
      { path: users, name: 'Users API', openedAt: 20, removedAt: null }
    ]);
  });

  it('lists a reopened collection by its opened time, keeping when it was removed', () => {
    jest.spyOn(Date, 'now').mockReturnValueOnce(10).mockReturnValueOnce(20).mockReturnValueOnce(30).mockReturnValueOnce(40);
    recentCollections.recordOpened([{ path: orders, name: 'Orders API' }]);
    recentCollections.recordRemoved([{ path: orders }]);
    recentCollections.recordOpened([{ path: users, name: 'Users API' }]);

    recentCollections.recordOpened([{ path: orders }]);

    expect(recentCollections.list()).toEqual([
      { path: orders, name: 'Orders API', openedAt: 40, removedAt: 20 },
      { path: users, name: 'Users API', openedAt: 30, removedAt: null }
    ]);
  });

  it('adds a row with only a removed time for a collection removed before it was recorded as opened', () => {
    jest.spyOn(Date, 'now').mockReturnValueOnce(10);

    recentCollections.recordRemoved([{ path: orders, name: 'Orders API' }]);

    expect(recentCollections.list()).toEqual([{ path: orders, name: 'Orders API', openedAt: null, removedAt: 10 }]);
  });

  it('sets created_at when a row is added and updated_at on every change to it', () => {
    const movedOrders = path.join(projectsFolder, 'workspace', 'collections', 'orders');
    const storedTimes = () => opened.db._db.prepare('SELECT opened_at, removed_at, created_at, updated_at FROM recent_collections').get();
    jest.spyOn(Date, 'now').mockReturnValueOnce(10).mockReturnValueOnce(20).mockReturnValueOnce(30).mockReturnValueOnce(40);

    recentCollections.recordOpened([{ path: orders, name: 'Orders API' }]);
    expect(storedTimes()).toEqual({ opened_at: 10, removed_at: null, created_at: 10, updated_at: 10 });

    recentCollections.recordRemoved([{ path: orders }]);
    recentCollections.updateName(orders, 'Orders');
    expect(storedTimes()).toEqual({ opened_at: 10, removed_at: 20, created_at: 10, updated_at: 30 });

    recentCollections.updatePath(orders, movedOrders);
    expect(storedTimes()).toEqual({ opened_at: 10, removed_at: 20, created_at: 10, updated_at: 40 });
  });

  it('refuses a row with neither an opened nor a removed time', () => {
    const insertRow = opened.db._db.prepare(
      'INSERT INTO recent_collections (path_normalized, path, name, created_at, updated_at) VALUES (?, ?, ?, 1, 1)'
    );

    expect(() => insertRow.run(orders, orders, 'Orders API')).toThrow('CHECK constraint failed');
  });

  it('keeps the 50 newest collections', () => {
    const collectionPaths = Array.from({ length: 60 }, (_value, index) => path.join(projectsFolder, `collection-${index}`));

    recentCollections.recordOpened(collectionPaths.map((collectionPath) => ({ path: collectionPath })));
    recentCollections.recordOpened([{ path: orders }]);

    expect(pathsOf(recentCollections.list())).toEqual([orders, ...collectionPaths.slice(0, 49)]);
    expect(storedRowCount()).toBe(50);
  });

  it('names a row after the given name, else the name it already has, else the folder', () => {
    const fileSystemRoot = path.parse(projectsFolder).root;

    recentCollections.recordOpened([{ path: orders, name: 'Orders API' }]);
    recentCollections.recordOpened([{ path: orders, name: '  ' }, { path: users, name: 42 }, { path: fileSystemRoot }]);

    expect(recentCollections.list().map((row) => row.name)).toEqual(['Orders API', 'users', fileSystemRoot]);
  });

  it('cuts names to 256 characters', () => {
    recentCollections.recordOpened([{ path: orders, name: 'x'.repeat(300) }]);

    expect(recentCollections.list()[0].name).toBe('x'.repeat(256));

    recentCollections.updateName(orders, 'y'.repeat(300));

    expect(recentCollections.list()[0].name).toBe('y'.repeat(256));
  });

  it('treats the slash, backslash and letter case spellings of a Windows path as one collection, keeping the first spelling', () => {
    onPlatform('win32');

    recentCollections.recordOpened([{ path: 'C:/Users/me/api', name: 'API' }]);
    recentCollections.recordOpened([{ path: 'C:\\Users\\me\\api' }]);
    recentCollections.recordOpened([{ path: 'c:\\users\\me\\api\\' }]);

    expect(recentCollections.list()).toEqual([{ path: 'C:\\Users\\me\\api', name: 'API', openedAt: expect.any(Number), removedAt: null }]);
    expect(recentCollections.updatePath('C:\\Users\\me\\api', 'C:\\Users\\Me\\API')).toBe(true);
    expect(pathsOf(recentCollections.list())).toEqual(['C:\\Users\\Me\\API']);
    expect(recentCollections.remove(['C:/USERS/ME/API'])).toBe(true);
    expect(recentCollections.list()).toEqual([]);
  });

  it('ignores a trailing slash and keeps case variants apart outside Windows', () => {
    onPlatform('darwin');

    recentCollections.recordOpened([{ path: '/Users/me/api/' }, { path: '/Users/me/api' }, { path: '/Users/me/API' }]);

    expect(pathsOf(recentCollections.list())).toEqual(['/Users/me/api', '/Users/me/API']);
  });

  it('records nothing for relative, empty or missing paths', () => {
    expect(recentCollections.recordOpened([{ path: 'projects/orders' }, { path: '' }, { path: 42 }, {}])).toBe(false);
    expect(storedRowCount()).toBe(0);
  });

  it('never records transient collections but records other collections in app data', () => {
    const transientFolder = path.join(mockUserData, 'tmp', 'transient');
    const notesCollection = path.join(mockUserData, 'tmp', 'transient-notes');
    const defaultWorkspaceCollection = path.join(mockUserData, 'default-workspace', 'collections', 'api');

    recentCollections.recordOpened([
      { path: transientFolder },
      { path: path.join(transientFolder, '4242', 'bruno-scratch-abc') },
      { path: notesCollection },
      { path: defaultWorkspaceCollection }
    ]);

    expect(pathsOf(recentCollections.list())).toEqual([notesCollection, defaultWorkspaceCollection]);
  });

  it('records every removal when several removals run at once', async () => {
    await Promise.all([orders, users, payments].map(async (collectionPath) => {
      await null;
      recentCollections.recordRemoved([{ path: collectionPath }]);
    }));

    expect(pathsOf(recentCollections.list())).toEqual([payments, users, orders]);
  });

  it.each([
    ['a row', (name, params) => name === 'upsert_opened_recent_collection' && params.path === payments],
    ['the trim', (name) => name === 'delete_recent_collections_over_limit']
  ])('keeps every row as it was, logs and reports no change when writing %s of a batch fails', (_label, isFailing) => {
    jest.spyOn(Date, 'now').mockReturnValueOnce(10).mockReturnValueOnce(20);
    recentCollections.recordOpened([{ path: users, name: 'Users API' }]);
    recentCollections.recordOpened([{ path: orders, name: 'Orders API' }]);
    const writeError = new Error('database or disk is full');
    const { execute } = opened.statements;
    jest.spyOn(opened.statements, 'execute').mockImplementation((name, params) => {
      if (isFailing(name, params)) {
        throw writeError;
      }
      return execute.call(opened.statements, name, params);
    });

    expect(recentCollections.recordOpened([{ path: payments }, { path: users }, { path: orders, name: 'Orders' }])).toBe(false);

    expect(console.error).toHaveBeenCalledWith('[recent-collections] recordOpened failed:', writeError);
    expect(recentCollections.list()).toEqual([
      { path: orders, name: 'Orders API', openedAt: 20, removedAt: null },
      { path: users, name: 'Users API', openedAt: 10, removedAt: null }
    ]);
  });

  it('fails the list, and logs every write and reports no change, while the database is unavailable', () => {
    const sqlite = jest.requireActual('../sqlite');
    getStatements.mockImplementation(sqlite.getStatements);
    transaction.mockImplementation(sqlite.transaction);
    jest.spyOn(console, 'warn').mockImplementation(() => {});

    expect(() => recentCollections.list()).toThrow('The database is unavailable, cannot run statement "list_recent_collections"');
    expect(recentCollections.recordOpened([{ path: orders }])).toBe(false);
    expect(recentCollections.recordRemoved([{ path: orders }])).toBe(false);
    expect(recentCollections.remove([orders])).toBe(false);
    expect(recentCollections.updatePath(orders, users)).toBe(false);
    expect(recentCollections.updateName(orders, 'Orders')).toBe(false);
    expect(console.error.mock.calls.map(([message, error]) => [message, error.message])).toEqual([
      ['[recent-collections] recordOpened failed:', 'The database is unavailable, cannot run a transaction'],
      ['[recent-collections] recordRemoved failed:', 'The database is unavailable, cannot run a transaction'],
      ['[recent-collections] remove failed:', 'The database is unavailable, cannot run a transaction'],
      ['[recent-collections] updatePath failed:', 'The database is unavailable, cannot run a transaction'],
      ['[recent-collections] updateName failed:', 'The database is unavailable, cannot run a transaction']
    ]);
  });

  it('renames a row in place and reports no change for an unknown row, a blank name or the same name', () => {
    jest.spyOn(Date, 'now').mockReturnValueOnce(10).mockReturnValueOnce(20);
    recentCollections.recordOpened([{ path: orders, name: 'Orders API' }]);
    recentCollections.recordOpened([{ path: users, name: 'Users API' }]);

    expect(recentCollections.updateName(orders, 'Orders')).toBe(true);
    expect(recentCollections.list()).toEqual([
      { path: users, name: 'Users API', openedAt: 20, removedAt: null },
      { path: orders, name: 'Orders', openedAt: 10, removedAt: null }
    ]);
    expect(recentCollections.updateName(orders, 'Orders')).toBe(false);
    expect(recentCollections.updateName(orders, '  ')).toBe(false);
    expect(recentCollections.updateName(payments, 'Payments')).toBe(false);
  });

  it('moves a row to its new folder, keeping its name, its opened and removed times and its place, and drops a stale row there', () => {
    const movedOrders = path.join(projectsFolder, 'workspace', 'collections', 'orders');
    jest.spyOn(Date, 'now').mockReturnValueOnce(10).mockReturnValueOnce(20).mockReturnValueOnce(30);
    recentCollections.recordOpened([{ path: movedOrders, name: 'Stale' }]);
    recentCollections.recordOpened([{ path: orders, name: 'Orders API' }]);
    recentCollections.recordOpened([{ path: users, name: 'Users API' }]);

    expect(recentCollections.updatePath(orders, movedOrders)).toBe(true);
    expect(recentCollections.list()).toEqual([
      { path: users, name: 'Users API', openedAt: 30, removedAt: null },
      { path: movedOrders, name: 'Orders API', openedAt: 20, removedAt: null }
    ]);
    expect(recentCollections.updatePath(payments, movedOrders)).toBe(false);
    expect(recentCollections.updatePath(movedOrders, 'workspace/collections/orders')).toBe(false);
  });

  it('forgets rows and reports no change when none match', () => {
    recentCollections.recordOpened([{ path: orders }, { path: users }]);

    expect(recentCollections.remove([orders, payments])).toBe(true);
    expect(pathsOf(recentCollections.list())).toEqual([users]);
    expect(recentCollections.remove([payments])).toBe(false);
    expect(recentCollections.remove([])).toBe(false);
  });

  it('lists what it recorded before the database file was closed and opened again, as after a restart', () => {
    const databasePath = path.join(mockUserData, 'bruno.db');
    const openDatabaseFile = () => {
      opened.db.close();
      opened = createDatabase(databasePath, { pragmas: { auto_vacuum: 'INCREMENTAL', journal_mode: 'WAL' } });
      useDatabase(opened);
    };
    jest.spyOn(Date, 'now').mockReturnValueOnce(10).mockReturnValueOnce(20).mockReturnValueOnce(30);

    openDatabaseFile();
    recentCollections.recordOpened([{ path: orders, name: 'Orders API' }]);
    recentCollections.recordOpened([{ path: users, name: 'Users API' }]);
    openDatabaseFile();
    recentCollections.recordOpened([{ path: payments, name: 'Payments' }]);

    expect(recentCollections.list()).toEqual([
      { path: payments, name: 'Payments', openedAt: 30, removedAt: null },
      { path: users, name: 'Users API', openedAt: 20, removedAt: null },
      { path: orders, name: 'Orders API', openedAt: 10, removedAt: null }
    ]);
  });
});
