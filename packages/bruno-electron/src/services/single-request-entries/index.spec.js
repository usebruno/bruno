const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

jest.mock('../sqlite', () => ({
  getStatements: jest.fn(),
  getFiles: jest.fn(),
  withSecureDelete: jest.fn((callback) => callback())
}));

const REQUEST = { method: 'GET', url: 'https://example.com/users', headers: {} };

describe('single-request-entries service', () => {
  let database;
  let filesDir;
  let requestExchanges;
  let singleRequestEntries;

  // Opens the exchange and adds its entry in one transaction, as the caller does.
  const send = (requestUid, { createdAt = 1000, workspaceUid = 'ws-1' } = {}) => database.db._transaction(() => {
    if (requestExchanges.open(requestUid, REQUEST)) {
      singleRequestEntries.add({ requestUid, workspaceUid, collectionUid: 'col-1', itemUid: 'item-1', createdAt });
    }
  });
  const clear = (clearEntries) => {
    database.db._transaction(clearEntries);
    return requestExchanges.sweep();
  };
  const list = (view, params = {}) => database.statements
    .execute(`list_${view}_single_request_entries`, { offset: 0, limit: 10, ...params })
    .map((row) => row.requestUid);
  const timeline = () => list('timeline', { collection_uid: 'col-1', item_uid: 'item-1' });
  const network = (workspaceUid = 'ws-1') => list('network', { workspace_uid: workspaceUid });

  beforeEach(() => {
    jest.resetModules();
    const sqlite = require('../sqlite');
    const { createDatabase } = require('@usebruno/sqlite');
    filesDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bruno-single-request-entries-'));
    database = createDatabase(':memory:', { filesDir, inlineMaxBytes: 64 });
    sqlite.getStatements.mockReturnValue(database.statements);
    sqlite.getFiles.mockReturnValue(database.files);
    ({ requestExchanges } = require('../request-exchange'));
    ({ singleRequestEntries } = require('./index'));
  });

  afterEach(() => {
    database.db.close();
    fs.rmSync(filesDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  });

  it('records the workspace the request was sent from', () => {
    send('req-1');

    expect(database.db._db.prepare('SELECT workspace_uid FROM single_request_entries').get().workspace_uid).toBe('ws-1');
  });

  it('lists a request in timeline and network, newest first', () => {
    send('req-1', { createdAt: 1000 });
    send('req-2', { createdAt: 2000 });

    expect(timeline()).toEqual(['req-2', 'req-1']);
    expect(network()).toEqual(['req-2', 'req-1']);
  });

  it('keeps listing a request in the other views when one view is cleared', async () => {
    send('req-1');

    await clear(() => singleRequestEntries.clearTimeline('col-1', 'item-1'));

    expect(timeline()).toEqual([]);
    expect(network()).toEqual(['req-1']);
  });

  it('drops the entry once every view is cleared', async () => {
    send('req-1');

    await clear(() => {
      singleRequestEntries.clearTimeline('col-1', 'item-1');
      singleRequestEntries.clearNetwork('ws-1');
    });

    expect(database.db._db.prepare('SELECT COUNT(*) AS count FROM single_request_entries').get().count).toBe(0);
  });

  it('lists and clears network by workspace', async () => {
    send('req-1');
    send('req-2', { workspaceUid: 'ws-2' });

    expect(network('ws-1')).toEqual(['req-1']);
    expect(network('ws-2')).toEqual(['req-2']);

    await clear(() => singleRequestEntries.clearNetwork('ws-2'));

    expect(network('ws-1')).toEqual(['req-1']);
    expect(network('ws-2')).toEqual([]);
  });

  it('removes every entry of a deleted workspace and sweeps its exchanges', async () => {
    send('req-1');
    send('req-2', { workspaceUid: 'ws-2' });

    await clear(() => singleRequestEntries.removeWorkspace('ws-2'));

    expect(network('ws-1')).toEqual(['req-1']);
    expect(database.db._db.prepare('SELECT request_uid FROM single_request_entries').all()).toEqual([{ request_uid: 'req-1' }]);
    expect(database.db._db.prepare('SELECT request_uid FROM request_exchanges').all()).toEqual([{ request_uid: 'req-1' }]);
  });

  it('drops the session views on start, and the entries and exchanges with them', async () => {
    send('req-1');

    await clear(() => singleRequestEntries.resetSession());

    expect(timeline()).toEqual([]);
    expect(network()).toEqual([]);
    expect(database.db._db.prepare('SELECT COUNT(*) AS count FROM single_request_entries').get().count).toBe(0);
    expect(database.db._db.prepare('SELECT COUNT(*) AS count FROM request_exchanges').get().count).toBe(0);
  });
});
