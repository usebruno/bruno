const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

jest.mock('electron', () => ({
  ipcMain: { handle: jest.fn(), on: jest.fn() },
  app: {
    on: jest.fn(),
    getPath: jest.fn(() => require('node:os').tmpdir()),
    getVersion: jest.fn(() => '1.0.0')
  }
}));

jest.mock('../sqlite', () => ({ getStatements: jest.fn(), getFiles: jest.fn(), withSecureDelete: jest.fn((callback) => callback()) }));

const MAX_PREVIEW_SIZE_MB = 10;
const MAX_PREVIEW_SIZE_BYTES = MAX_PREVIEW_SIZE_MB * 1024 * 1024;

const EVENT_DATA = { collectionUid: 'col-1', itemUid: 'item-1' };

const REQUEST_SENT = { method: 'GET', url: 'https://example.com/userinfo', headers: {} };

describe('runner-exchange service', () => {
  let getStatements;
  let getFiles;
  let withSecureDelete;
  let error;

  beforeEach(() => {
    jest.resetModules();
    ({ getStatements, getFiles, withSecureDelete } = require('../sqlite'));
    error = jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    error.mockRestore();
  });

  const INLINE_MAX = 64;
  let opened;
  let filesDir;
  let runnerExchanges;

  const roundTrip = async ({ requestSent, responseReceived, disableParsingResponseJson }) => {
    if (requestSent) {
      await runnerExchanges.store({ requestUid: 'run-1', eventData: EVENT_DATA, requestSent });
    }
    await runnerExchanges.store({ requestUid: 'run-1', eventData: EVENT_DATA, responseReceived, disableParsingResponseJson });
    return runnerExchanges.read('run-1');
  };

  const responseWithBody = (body, headers = { 'content-type': 'application/json' }) => {
    const dataBuffer = Buffer.from(body);
    const { data } = jest.requireActual('../../utils/common').parseDataFromResponse({ data: dataBuffer, headers });
    return { status: 200, statusText: 'OK', headers, duration: 34, size: dataBuffer.length, data, dataBuffer: dataBuffer.toString('base64') };
  };

  beforeEach(() => {
    const { createDatabase } = require('@usebruno/sqlite');
    filesDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bruno-runner-exchange-'));
    opened = createDatabase(':memory:', { filesDir, inlineMaxBytes: INLINE_MAX });
    getStatements.mockReturnValue(opened.statements);
    getFiles.mockReturnValue(opened.files);
    ({ runnerExchanges } = require('./index'));
  });

  afterEach(() => {
    opened.db.close();
    fs.rmSync(filesDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  });

  describe('iteration index', () => {
    const storedIterationIndex = (requestUid) =>
      opened.db._db.prepare('SELECT iteration_index FROM runner_responses WHERE request_uid = ?').get(requestUid).iteration_index;

    it('stores the iteration the request ran in', async () => {
      await runnerExchanges.store({ requestUid: 'run-1', eventData: { ...EVENT_DATA, iterationIndex: 2 }, requestSent: REQUEST_SENT });

      expect(storedIterationIndex('run-1')).toBe(2);
    });

    it('stores the first iteration when the run has no iterations', async () => {
      await runnerExchanges.store({ requestUid: 'run-1', eventData: EVENT_DATA, requestSent: REQUEST_SENT });

      expect(storedIterationIndex('run-1')).toBe(0);
    });
  });

  it('returns null when nothing was stored', async () => {
    expect(await runnerExchanges.read('missing')).toBeNull();
  });

  it('rebuilds the parsed json body from the stored bytes', async () => {
    const responseReceived = responseWithBody('{"ok":true}');

    const exchange = await roundTrip({ requestSent: REQUEST_SENT, responseReceived });

    expect(exchange.requestSent).toEqual(REQUEST_SENT);
    expect(exchange.responseReceived).toEqual(responseReceived);
    expect(exchange.responseReceived.data).toEqual({ ok: true });
  });

  it('rebuilds a body that spilled to disk', async () => {
    const payload = { items: Array.from({ length: 20 }, (_, i) => ({ id: i })) };
    const responseReceived = responseWithBody(JSON.stringify(payload));

    const exchange = await roundTrip({ responseReceived });

    expect(fs.readdirSync(filesDir).length).toBeGreaterThan(0);
    expect(exchange.responseReceived).toEqual(responseReceived);
    expect(exchange.responseReceived.data).toEqual(payload);
  });

  it('keeps the body a string when json parsing was disabled', async () => {
    const responseReceived = { ...responseWithBody('{"ok":true}'), data: '{"ok":true}' };

    const exchange = await roundTrip({ responseReceived, disableParsingResponseJson: true });

    expect(exchange.responseReceived.data).toBe('{"ok":true}');
  });

  it('decodes the body with the charset from the headers', async () => {
    const headers = { 'content-type': 'text/plain; charset=latin1' };
    const dataBuffer = Buffer.from('caf\u00e9', 'latin1');
    const responseReceived = {
      status: 200,
      headers,
      data: 'caf\u00e9',
      dataBuffer: dataBuffer.toString('base64')
    };

    const exchange = await roundTrip({ responseReceived });

    expect(exchange.responseReceived.data).toBe('caf\u00e9');
    expect(exchange.responseReceived.dataBuffer).toBe(dataBuffer.toString('base64'));
  });

  it('rebuilds an empty body', async () => {
    const responseReceived = { status: 204, statusText: 'No Content', headers: {}, data: '', dataBuffer: '' };

    const exchange = await roundTrip({ responseReceived });

    expect(exchange.responseReceived).toEqual(responseReceived);
  });

  // Reports the stored body of run-1 as `size` bytes, and returns a mock that records reads of it.
  const fakeBodySize = (size) => {
    const { bodyFileId } = opened.statements.execute('get_runner_response', { request_uid: 'run-1' });
    const { findMany } = opened.files;
    const readBody = jest.fn();
    jest.spyOn(opened.files, 'findMany').mockImplementation((ids) => {
      const found = findMany.call(opened.files, ids);
      const bodyFile = found.get(bodyFileId);
      if (bodyFile) found.set(bodyFileId, { ...bodyFile, size, read: readBody.mockImplementation(bodyFile.read) });
      return found;
    });
    return readBody;
  };

  describe('by body size', () => {
    const body = JSON.stringify({ items: Array.from({ length: 20 }, (_, i) => ({ id: i })) });

    const storeWithBodySize = async (size) => {
      await roundTrip({ requestSent: REQUEST_SENT, responseReceived: responseWithBody(body) });
      fakeBodySize(size);
    };

    it('returns a body right at the max preview size', async () => {
      await storeWithBodySize(MAX_PREVIEW_SIZE_BYTES);

      expect((await runnerExchanges.read('run-1', MAX_PREVIEW_SIZE_MB)).responseReceived.dataBuffer).toBe(Buffer.from(body).toString('base64'));
    });

    it('holds back a body over the max preview size the caller passes', async () => {
      await storeWithBodySize(20 * 1024 * 1024);

      expect((await runnerExchanges.read('run-1', 10)).responseReceived.dataBuffer).toBeNull();
      expect((await runnerExchanges.read('run-1', 30)).responseReceived.dataBuffer).toBe(Buffer.from(body).toString('base64'));
    });
  });

  describe('when the body is over the renderable limit', () => {
    const body = JSON.stringify({ items: Array.from({ length: 20 }, (_, i) => ({ id: i })) });
    let readBody;

    beforeEach(async () => {
      await roundTrip({ requestSent: REQUEST_SENT, responseReceived: responseWithBody(body) });
      readBody = fakeBodySize(MAX_PREVIEW_SIZE_BYTES + 1);
    });

    it('returns the request and the response metadata without the body', async () => {
      const { requestSent, responseReceived } = await runnerExchanges.read('run-1', MAX_PREVIEW_SIZE_MB);

      expect(requestSent).toEqual(REQUEST_SENT);
      expect(responseReceived).toMatchObject({ status: 200, statusText: 'OK', size: body.length });
      expect(responseReceived.data).toBeNull();
      expect(responseReceived.dataBuffer).toBeNull();
      expect(responseReceived).toMatchObject({ isBodyHeldBack: true, storedIn: 'runner', storedRequestUid: 'run-1' });
    });

    it('never reads the body file', async () => {
      await runnerExchanges.read('run-1', MAX_PREVIEW_SIZE_MB);

      expect(readBody).not.toHaveBeenCalled();
    });
  });

  describe('saving the body to a file', () => {
    let destination;

    beforeEach(() => {
      destination = path.join(filesDir, 'saved', 'response.json');
      fs.mkdirSync(path.dirname(destination));
    });

    it('copies a body that spilled to disk', async () => {
      const body = JSON.stringify({ items: Array.from({ length: 20 }, (_, i) => ({ id: i })) });
      await roundTrip({ responseReceived: responseWithBody(body) });

      await runnerExchanges.saveBody('run-1', destination);

      expect(fs.readFileSync(destination, 'utf8')).toBe(body);
    });

    it('writes a body kept inline on the row', async () => {
      await roundTrip({ responseReceived: responseWithBody('{"ok":true}') });

      await runnerExchanges.saveBody('run-1', destination);

      expect(fs.readFileSync(destination, 'utf8')).toBe('{"ok":true}');
    });

    it('writes an empty file for an empty body', async () => {
      await roundTrip({ responseReceived: { status: 204, headers: {}, data: '', dataBuffer: '' } });

      await runnerExchanges.saveBody('run-1', destination);

      expect(fs.readFileSync(destination, 'utf8')).toBe('');
    });

    it('fails when only the request was stored', async () => {
      await runnerExchanges.store({ requestUid: 'run-1', eventData: EVENT_DATA, requestSent: REQUEST_SENT });

      await expect(runnerExchanges.saveBody('run-1', destination)).rejects.toThrow('could not be found');
      expect(fs.existsSync(destination)).toBe(false);
    });

    it('fails when nothing was stored', async () => {
      await expect(runnerExchanges.saveBody('missing', destination)).rejects.toThrow('could not be found');
    });
  });

  it('stores the body once rather than again inside the response json', async () => {
    const body = JSON.stringify({ items: Array.from({ length: 20 }, (_, i) => ({ id: i })) });

    await roundTrip({ responseReceived: responseWithBody(body) });

    const row = opened.statements.execute('get_runner_response', { request_uid: 'run-1' });
    const metadata = JSON.parse(Buffer.from(await opened.files.read(row.responseFileId)).toString());
    expect(metadata).not.toHaveProperty('data');
    expect(metadata).not.toHaveProperty('dataBuffer');
  });

  describe('timestamps', () => {
    const timestamps = () => opened.db._db
      .prepare('SELECT created_at, updated_at FROM runner_responses WHERE request_uid = ?')
      .get('run-1');

    it('stamps a new row in epoch seconds', async () => {
      const before = Math.floor(Date.now() / 1000);

      await runnerExchanges.store({ requestUid: 'run-1', eventData: EVENT_DATA, requestSent: REQUEST_SENT });

      const { created_at, updated_at } = timestamps();
      expect(created_at).toBeGreaterThanOrEqual(before);
      expect(updated_at).toBe(created_at);
    });

    it('keeps created_at and refreshes updated_at when the response is written', async () => {
      await runnerExchanges.store({ requestUid: 'run-1', eventData: EVENT_DATA, requestSent: REQUEST_SENT });
      opened.db._db.prepare('UPDATE runner_responses SET created_at = 1, updated_at = 1').run();

      await runnerExchanges.store({ requestUid: 'run-1', eventData: EVENT_DATA, responseReceived: responseWithBody('{"ok":true}') });

      const { created_at, updated_at } = timestamps();
      expect(created_at).toBe(1);
      expect(updated_at).toBeGreaterThan(1);
      expect((await runnerExchanges.read('run-1')).requestSent).toEqual(REQUEST_SENT);
    });
  });

  describe('clearing a collection', () => {
    const fileRowCount = () => opened.db._db.prepare('SELECT COUNT(*) AS n FROM files').get().n;

    it('removes the rows and every file they point at', async () => {
      const body = JSON.stringify({ items: Array.from({ length: 20 }, (_, i) => ({ id: i })) });
      await roundTrip({ requestSent: REQUEST_SENT, responseReceived: responseWithBody(body) });
      expect(fileRowCount()).toBe(3);

      await runnerExchanges.clearForCollection('col-1');

      expect(await runnerExchanges.read('run-1')).toBeNull();
      expect(fileRowCount()).toBe(0);
      expect(fs.readdirSync(filesDir)).toHaveLength(0);
    });

    it('clears every collection and its files at once', async () => {
      const body = JSON.stringify({ items: Array.from({ length: 20 }, (_, i) => ({ id: i })) });
      await roundTrip({ requestSent: REQUEST_SENT, responseReceived: responseWithBody(body) });
      await runnerExchanges.store({ requestUid: 'run-2', eventData: { collectionUid: 'col-2' }, responseReceived: responseWithBody('{"other":true}') });

      await runnerExchanges.clearAll();

      expect(await runnerExchanges.read('run-1')).toBeNull();
      expect(await runnerExchanges.read('run-2')).toBeNull();
      expect(fileRowCount()).toBe(0);
      expect(fs.readdirSync(filesDir)).toHaveLength(0);
    });

    it('deletes the rows and files under secure delete', async () => {
      let rowsDuringScrub;
      withSecureDelete.mockImplementationOnce(async (callback) => {
        await callback();
        rowsDuringScrub = fileRowCount();
      });
      await roundTrip({ requestSent: REQUEST_SENT, responseReceived: responseWithBody('{"ok":true}') });

      await runnerExchanges.clearAll();

      expect(rowsDuringScrub).toBe(0);
    });

    it('leaves another collection alone', async () => {
      await roundTrip({ responseReceived: responseWithBody('{"ok":true}') });
      await runnerExchanges.store({ requestUid: 'run-2', eventData: { collectionUid: 'col-2' }, responseReceived: responseWithBody('{"other":true}') });

      await runnerExchanges.clearForCollection('col-1');

      expect((await runnerExchanges.read('run-2')).responseReceived.data).toEqual({ other: true });
    });
  });
});
