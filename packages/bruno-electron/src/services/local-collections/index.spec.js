jest.mock('electron', () => ({
  app: { getPath: jest.fn(() => require('node:os').tmpdir()) }
}));

jest.mock('../sqlite', () => ({ getStatements: jest.fn(), transaction: jest.fn() }));

const { createDatabase } = require('@usebruno/sqlite');
const { getStatements, transaction } = require('../sqlite');
const localCollections = require('./index');

const payments = { path: '/work/payments', name: 'Payments', mtime: 1700000000000, locationId: '/work' };
const orders = { path: '/work/orders', name: 'Orders', mtime: 1700000000500, locationId: '/work' };
const api = { path: '/elsewhere/api', name: 'API', mtime: 0, locationId: 'recents' };

const asListed = ({ locationId, ...row }) => row;

describe('local collections service', () => {
  let opened;

  beforeEach(() => {
    jest.clearAllMocks();
    opened = createDatabase(':memory:');
    getStatements.mockReturnValue(opened.statements);
    transaction.mockImplementation((callback) => opened.db._transaction(callback));
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
    opened.db.close();
  });

  it('lists nothing before a scan is saved', () => {
    expect(localCollections.list()).toEqual([]);
  });

  it('lists a saved scan in the order it was found, without the location that found each row', () => {
    localCollections.replace([payments, api]);

    expect(localCollections.list()).toEqual([asListed(payments), asListed(api)]);
  });

  it('replaces the whole earlier scan', () => {
    localCollections.replace([payments, api]);
    localCollections.replace([orders]);

    expect(localCollections.list()).toEqual([asListed(orders)]);
  });

  it('clears the saved scan when a scan found nothing', () => {
    localCollections.replace([payments]);
    localCollections.replace([]);

    expect(localCollections.list()).toEqual([]);
  });

  it('keeps one row per folder, holding what the scan found last', () => {
    localCollections.replace([{ ...payments, name: 'payments', mtime: 1 }, orders, { ...payments, path: '/work/payments/' }]);

    expect(localCollections.list()).toEqual([{ ...asListed(payments), path: '/work/payments/' }, asListed(orders)]);
  });

  it('skips a row without an absolute path, names a row after its folder when it has no usable name, and stores a change time it cannot use as 0', () => {
    localCollections.replace([
      null,
      { ...orders, path: 'work/orders' },
      { ...payments, name: '', mtime: Number.NaN },
      { ...orders, name: '   ', mtime: -5 },
      { ...api, name: undefined, mtime: 12.7 }
    ]);

    expect(localCollections.list()).toEqual([
      { ...asListed(payments), name: 'payments', mtime: 0 },
      { ...asListed(orders), name: 'orders', mtime: 0 },
      { ...asListed(api), name: 'api', mtime: 12 }
    ]);
  });

  it('saves at most the first 12,000 collections of a scan', () => {
    const collections = Array.from({ length: 12001 }, (_value, index) => ({ ...payments, path: `/work/c${index}` }));

    localCollections.replace(collections);

    const saved = localCollections.list();
    expect(saved).toHaveLength(12000);
    expect(saved[saved.length - 1].path).toBe('/work/c11999');
  });

  it('stamps when a collection was first saved, and when a scan or a rename last updated it', () => {
    const timesOf = () => opened.db._db.prepare('SELECT path, created_at, updated_at FROM local_collections ORDER BY id').all();
    const now = jest.spyOn(Date, 'now');

    now.mockReturnValue(1000);
    localCollections.replace([payments]);
    now.mockReturnValue(2000);
    localCollections.replace([payments, orders]);
    now.mockReturnValue(3000);
    localCollections.updateName(orders.path, 'Orders API');

    expect(timesOf()).toEqual([
      { path: payments.path, created_at: 1000, updated_at: 2000 },
      { path: orders.path, created_at: 2000, updated_at: 3000 }
    ]);
  });

  it('still removes what a scan no longer finds when the clock went back since the last save', () => {
    const now = jest.spyOn(Date, 'now');
    now.mockReturnValue(5000);
    localCollections.replace([payments, api]);

    now.mockReturnValue(1000);
    localCollections.replace([orders]);

    expect(localCollections.list()).toEqual([asListed(orders)]);
    expect(opened.db._db.prepare('SELECT created_at, updated_at FROM local_collections').get()).toEqual({ created_at: 5001, updated_at: 5001 });
  });

  it('keeps the earlier scan, and logs, when saving a scan fails part way', () => {
    localCollections.replace([payments]);
    const writeError = new Error('database or disk is full');
    const { execute } = opened.statements;
    jest.spyOn(opened.statements, 'execute').mockImplementation((name, params) => {
      if (name === 'upsert_local_collection' && params.path === orders.path) {
        throw writeError;
      }
      return execute.call(opened.statements, name, params);
    });

    localCollections.replace([api, orders]);

    expect(console.error).toHaveBeenCalledWith('[local-collections] replace failed:', writeError);
    expect(localCollections.list()).toEqual([asListed(payments)]);
  });

  it('removes the rows of the given folders only, however their paths are spelled', () => {
    localCollections.replace([payments, orders, api]);

    localCollections.remove(['/work/orders/', '/work/missing', 'elsewhere/api']);

    expect(localCollections.list()).toEqual([asListed(payments), asListed(api)]);
  });

  it('opens no transaction when there is no folder to remove', () => {
    localCollections.remove([]);
    localCollections.remove(['work/orders', '']);

    expect(transaction).not.toHaveBeenCalled();
  });

  it('renames the row of a folder, and ignores a blank name, a name of only spaces or a folder it does not list', () => {
    localCollections.replace([payments, orders]);

    localCollections.updateName(payments.path, 'Billing');
    localCollections.updateName(orders.path, '');
    localCollections.updateName(orders.path, '   ');
    localCollections.updateName('/work/missing', 'Missing');

    expect(localCollections.list()).toEqual([{ ...asListed(payments), name: 'Billing' }, asListed(orders)]);
  });

  (process.platform === 'win32' ? it : it.skip)('finds a folder in any letter case on Windows', () => {
    const billing = { ...payments, path: 'C:\\Work\\Payments' };
    localCollections.replace([billing, { ...orders, path: 'C:\\Work\\Orders' }, { ...orders, path: 'C:\\WORK\\ORDERS', name: 'Orders API' }]);

    expect(localCollections.list()).toEqual([asListed(billing), { ...asListed(orders), path: 'C:\\WORK\\ORDERS', name: 'Orders API' }]);

    localCollections.updateName('c:\\work\\payments', 'Billing');
    localCollections.remove(['c:\\work\\orders']);

    expect(localCollections.list()).toEqual([{ ...asListed(billing), name: 'Billing' }]);
  });

  it('lists nothing, saves nothing and logs each call while the database is unavailable', () => {
    const sqlite = jest.requireActual('../sqlite');
    getStatements.mockImplementation(sqlite.getStatements);
    transaction.mockImplementation(sqlite.transaction);
    jest.spyOn(console, 'warn').mockImplementation(() => {});

    expect(localCollections.list()).toEqual([]);
    expect(() => localCollections.replace([payments])).not.toThrow();
    expect(() => localCollections.remove([payments.path])).not.toThrow();
    expect(() => localCollections.updateName(payments.path, 'Billing')).not.toThrow();
    expect(console.error.mock.calls.map(([message, error]) => [message, error.message])).toEqual([
      ['[local-collections] list failed:', 'The database is unavailable, cannot run statement "list_local_collections"'],
      ['[local-collections] replace failed:', 'The database is unavailable, cannot run a transaction'],
      ['[local-collections] remove failed:', 'The database is unavailable, cannot run a transaction'],
      ['[local-collections] updateName failed:', 'The database is unavailable, cannot run statement "update_local_collection_name"']
    ]);
  });
});
