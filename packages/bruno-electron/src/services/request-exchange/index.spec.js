const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

jest.mock('../sqlite', () => ({
  getStatements: jest.fn(),
  getFiles: jest.fn(),
  withSecureDelete: jest.fn((callback) => callback())
}));
jest.mock('../../store/preferences', () => ({ getPreferences: () => ({ response: { maxPreviewSizeMB: 1 } }) }));

const ENTRY = { workspaceUid: 'ws-1', collectionUid: 'col-1', itemUid: 'item-1', createdAt: 1000 };
const REQUEST = { method: 'POST', url: 'https://example.com/token', headers: { authorization: 'Bearer secret' } };

const responseWithBody = (body, extra = {}) => {
  const dataBuffer = Buffer.from(body);
  return {
    status: 200,
    statusText: 'OK',
    headers: { 'content-type': 'application/json' },
    duration: 12,
    size: dataBuffer.length,
    dataBuffer: dataBuffer.toString('base64'),
    ...extra
  };
};

describe('request-exchange service', () => {
  let database;
  let filesDir;
  let requestExchanges;
  let singleRequestEntries;

  // Opens the exchange and adds its entry in one transaction, as the caller does.
  const open = (request = REQUEST) => {
    let isOpened = false;
    database.db._transaction(() => {
      isOpened = requestExchanges.open('req-1', request);
      if (isOpened) singleRequestEntries.add({ requestUid: 'req-1', ...ENTRY });
    });
    return isOpened;
  };
  const store = (leg) => requestExchanges.store({ requestUid: 'req-1', ...leg });
  const send = async () => {
    open();
    await store({ request: REQUEST });
  };
  const clearViews = () => {
    database.db._transaction(() => {
      singleRequestEntries.clearTimeline('col-1', 'item-1');
      singleRequestEntries.clearNetwork('ws-1');
    });
    return requestExchanges.sweep();
  };
  const exchangeCount = () => database.db._db.prepare('SELECT COUNT(*) AS count FROM request_exchanges').get().count;

  beforeEach(() => {
    jest.resetModules();
    const sqlite = require('../sqlite');
    const { createDatabase } = require('@usebruno/sqlite');
    filesDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bruno-request-exchange-'));
    database = createDatabase(':memory:', { filesDir, inlineMaxBytes: 64 });
    sqlite.getStatements.mockReturnValue(database.statements);
    sqlite.getFiles.mockReturnValue(database.files);
    ({ requestExchanges } = require('./index'));
    ({ singleRequestEntries } = require('../single-request-entries'));
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    console.error.mockRestore();
    database.db.close();
    fs.rmSync(filesDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  });

  it('stores each leg and reads the exchange back', async () => {
    await send();
    await store({ response: responseWithBody('{"token":"abc"}') });
    await store({ tests: [{ status: 'pass' }] });
    await store({ assertions: [{ status: 'fail' }] });

    const exchange = await requestExchanges.read('req-1');

    expect(exchange.request).toEqual(REQUEST);
    expect(exchange.response).toMatchObject({ status: 200, statusText: 'OK', data: { token: 'abc' } });
    expect(exchange.tests).toEqual([{ status: 'pass' }]);
    expect(exchange.assertions).toEqual([{ status: 'fail' }]);
  });

  it('opens an exchange only once', async () => {
    await send();

    expect(open({ method: 'GET', url: 'https://example.com/other' })).toBe(false);
    expect((await requestExchanges.read('req-1')).request).toEqual(REQUEST);
  });

  it('keeps the JSON body unparsed when the request asked for it', async () => {
    await send();
    await store({ response: responseWithBody('{"id":12345678901234567890}'), disableParsingResponseJson: true });

    expect((await requestExchanges.read('req-1')).response.data).toBe('{"id":12345678901234567890}');
  });

  it('labels a response that only carries an error', async () => {
    await send();
    await store({ response: { error: 'connect ECONNREFUSED' } });

    expect(database.db._db.prepare('SELECT status_text FROM request_exchanges').get().status_text).toBe('Error');
  });

  it('holds back a body over the preview size and marks where it is stored', async () => {
    await send();
    await store({ response: responseWithBody('x'.repeat(1024 * 1024 + 1), { headers: { 'content-type': 'text/plain' } }) });

    expect((await requestExchanges.read('req-1')).response).toMatchObject({
      data: null,
      dataBuffer: null,
      isBodyHeldBack: true,
      storedIn: 'request',
      storedRequestUid: 'req-1'
    });
  });

  it('sweeps an exchange and its files once no entry refers to it', async () => {
    await send();
    await store({ response: responseWithBody('y'.repeat(256)) });

    await clearViews();

    expect(exchangeCount()).toBe(0);
    expect(fs.readdirSync(filesDir)).toEqual([]);
    expect(await requestExchanges.read('req-1')).toBeNull();
  });

  it('keeps an exchange an entry still refers to', async () => {
    await send();

    await requestExchanges.sweep();

    expect(exchangeCount()).toBe(1);
  });

  it('keeps no files for a response whose exchange was swept while it was in flight', async () => {
    await send();
    await clearViews();

    expect(await store({ response: responseWithBody('z'.repeat(256)) })).toBe(false);
    expect(fs.readdirSync(filesDir)).toEqual([]);
  });

  it('logs and returns false when saving a leg fails, instead of rejecting', async () => {
    await send();
    const { execute } = database.statements;
    jest.spyOn(database.statements, 'execute').mockImplementation((name, params) => {
      if (name === 'update_request_exchange') throw new Error('SQLITE_FULL: database or disk is full');
      return execute.call(database.statements, name, params);
    });

    await expect(store({ response: responseWithBody('{"token":"abc"}') })).resolves.toBe(false);
    expect(console.error).toHaveBeenCalledWith('[request] failed to store exchange', 'req-1', expect.any(Error));
  });
});
