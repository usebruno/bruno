const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

jest.mock('../sqlite', () => ({
  getStatements: jest.fn(),
  getFiles: jest.fn(),
  transaction: jest.fn(),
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

describe('request-logs service', () => {
  let database;
  let filesDir;
  let requestLogs;
  let withSecureDelete;

  const raw = () => database.db._db;
  const open = ({ requestUid = 'req-1', request = REQUEST, views = ['timeline', 'network'], itemType = 'http-request', ...entry } = {}) =>
    requestLogs.open({ requestUid, itemType, request, views, ...ENTRY, ...entry });
  const send = async (options) => {
    open(options);
    await requestLogs.storeRequest(options?.requestUid ?? 'req-1', options?.request ?? REQUEST);
  };
  const logUids = () => raw().prepare('SELECT request_uid FROM request_logs ORDER BY request_uid').all().map((row) => row.request_uid);
  const fileCount = () => raw().prepare('SELECT COUNT(*) AS count FROM files').get().count;

  beforeEach(() => {
    jest.resetModules();
    const sqlite = require('../sqlite');
    const { createDatabase } = require('@usebruno/sqlite');
    filesDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bruno-request-logs-'));
    database = createDatabase(':memory:', { filesDir, inlineMaxBytes: 64 });
    sqlite.getStatements.mockReturnValue(database.statements);
    sqlite.getFiles.mockReturnValue(database.files);
    sqlite.transaction.mockImplementation((callback) => database.db._transaction(callback));
    ({ withSecureDelete } = sqlite);
    ({ requestLogs } = require('./index'));
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    console.error.mockRestore();
    database.db.close();
    fs.rmSync(filesDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  });

  describe('opening a log', () => {
    it('stores the protocol of the item type', () => {
      open({ itemType: 'graphql-request' });

      expect(raw().prepare('SELECT protocol, request_method, request_url FROM request_logs').get()).toEqual({
        protocol: 'graphql',
        request_method: 'POST',
        request_url: 'https://example.com/token'
      });
    });

    it('opens a log only once and keeps its first request', async () => {
      await send();

      expect(open({ request: { method: 'GET', url: 'https://example.com/other' } })).toBe(false);
      expect((await requestLogs.read('req-1')).request).toEqual({ ...REQUEST, timestamp: ENTRY.createdAt });
    });

    it('lists the log in the views it is opened for', () => {
      open({ views: ['timeline'] });

      expect(requestLogs.timeline.list({ collectionUid: 'col-1', itemUid: 'item-1', limit: 10, offset: 0 })).toHaveLength(1);
      expect(requestLogs.network.list({ methods: ['POST'], limit: 10, offset: 0 })).toHaveLength(0);
    });

    it('records the iteration of a runner log', () => {
      open({ views: ['runner'], iterationIndex: 3 });

      expect(raw().prepare('SELECT iteration_index FROM runner_entries').get().iteration_index).toBe(3);
    });

    it('keeps only the uid, name and colour of each environment', async () => {
      const collectionEnvironment = {
        uid: 'env-1',
        name: 'Staging',
        color: '#f59e0b',
        extends: 'Base',
        variables: [{ name: 'token', value: 'collection-secret', secret: true }],
        inheritedVariables: [{ name: 'host', value: 'staging.example.com' }]
      };
      const globalEnvironment = { uid: 'genv-1', name: 'Shared', variables: [{ name: 'apiKey', value: 'global-secret' }] };

      await send({ collectionEnvironment, globalEnvironment });

      const row = raw().prepare('SELECT collection_environment, global_environment FROM request_logs').get();
      expect(JSON.parse(row.collection_environment)).toEqual({ uid: 'env-1', name: 'Staging', color: '#f59e0b' });
      expect(JSON.parse(row.global_environment)).toEqual({ uid: 'genv-1', name: 'Shared', color: null });
      expect(JSON.stringify(row)).not.toMatch(/secret|staging\.example\.com|Base/);

      const log = await requestLogs.read('req-1');
      expect(log.collectionEnvironment).toEqual({ uid: 'env-1', name: 'Staging', color: '#f59e0b' });
      expect(log.globalEnvironment).toEqual({ uid: 'genv-1', name: 'Shared', color: null });
    });

    it('stores no environment when none is active', async () => {
      await send();

      const log = await requestLogs.read('req-1');
      expect(log.collectionEnvironment).toBeNull();
      expect(log.globalEnvironment).toBeNull();
    });

    it.each([
      [{ itemType: 'folder' }, 'Cannot log a request of type "folder"'],
      [{ views: ['archive'] }, 'Cannot list a request log in "archive"']
    ])('rejects %p without storing anything', (options, message) => {
      expect(() => open(options)).toThrow(message);
      expect(logUids()).toEqual([]);
    });
  });

  describe('storing and reading a log', () => {
    it('stores each leg and reads the log back', async () => {
      await send();
      await requestLogs.storeResponse('req-1', responseWithBody('{"token":"abc"}'));
      await requestLogs.storeResults('req-1', { tests: [{ status: 'pass' }] });
      await requestLogs.storeResults('req-1', { assertions: [{ status: 'fail' }] });

      const log = await requestLogs.read('req-1');

      expect(log.request).toEqual({ ...REQUEST, timestamp: ENTRY.createdAt });
      expect(log.response).toMatchObject({ status: 200, statusText: 'OK', headers: { 'content-type': 'application/json' }, data: { token: 'abc' } });
      expect(log.tests).toEqual([{ status: 'pass' }]);
      expect(log.assertions).toEqual([{ status: 'fail' }]);
    });

    it('reads no request for a log whose request was not stored, and still reads its response', async () => {
      open();
      await requestLogs.storeResponse('req-1', responseWithBody('{"token":"abc"}'));

      const log = await requestLogs.read('req-1');

      expect(log.request).toBeNull();
      expect(log.response).toMatchObject({ status: 200, data: { token: 'abc' } });
    });

    it('reads a request stored without headers as one with an empty header set', async () => {
      const request = { method: 'GET', url: 'https://example.com/ping', headers: {} };
      await send({ request });

      expect((await requestLogs.read('req-1')).request).toEqual({ ...request, timestamp: ENTRY.createdAt });
    });

    it('stores the request headers and body, and the response metadata, headers and body as separate files', async () => {
      const request = { ...REQUEST, headers: { 'content-type': 'application/json' }, data: { a: 1 }, dataBuffer: Buffer.from('{"a":1}') };
      await send({ request });
      await requestLogs.storeResponse('req-1', responseWithBody('{"token":"abc"}'));

      const row = raw().prepare('SELECT * FROM request_logs').get();
      const fileColumns = Object.keys(row).filter((column) => column.endsWith('_file_id'));

      expect(fileColumns).toHaveLength(5);
      fileColumns.forEach((column) => expect(row[column]).toEqual(expect.any(Number)));
      expect(new Set(fileColumns.map((column) => row[column])).size).toBe(5);
    });

    it('rebuilds the request body from its bytes', async () => {
      const request = { ...REQUEST, headers: { 'content-type': 'application/json' }, data: { a: 1 }, dataBuffer: Buffer.from('{"a":1}') };
      await send({ request });

      expect((await requestLogs.read('req-1')).request).toEqual({
        ...request,
        dataBuffer: Buffer.from('{"a":1}').toString('base64'),
        timestamp: ENTRY.createdAt
      });
    });

    it('records the response summary on the row', async () => {
      await send();
      await requestLogs.storeResponse('req-1', responseWithBody('{}'));

      expect(raw().prepare('SELECT response_status, response_status_text, response_size, round_trip_ms FROM request_logs').get()).toEqual({
        response_status: 200,
        response_status_text: 'OK',
        response_size: 2,
        round_trip_ms: 12
      });
    });

    it('labels a response that only carries an error', async () => {
      await send();
      await requestLogs.storeResponse('req-1', { error: 'connect ECONNREFUSED' });

      expect(raw().prepare('SELECT response_status_text FROM request_logs').get().response_status_text).toBe('Error');
    });

    it('keeps the JSON body unparsed when the request asked for it', async () => {
      await send();
      await requestLogs.storeResponse('req-1', responseWithBody('{"id":12345678901234567890}'), { disableParsingResponseJson: true });

      expect((await requestLogs.read('req-1')).response.data).toBe('{"id":12345678901234567890}');
    });

    it('rebuilds a body that spilled to disk', async () => {
      const payload = { items: Array.from({ length: 20 }, (_, i) => ({ id: i })) };
      await send();
      await requestLogs.storeResponse('req-1', responseWithBody(JSON.stringify(payload)));

      expect(fs.readdirSync(filesDir).length).toBeGreaterThan(0);
      expect((await requestLogs.read('req-1')).response.data).toEqual(payload);
    });

    it('decodes the body with the charset from the headers', async () => {
      const dataBuffer = Buffer.from('café', 'latin1');
      await send();
      await requestLogs.storeResponse('req-1', { status: 200, headers: { 'content-type': 'text/plain; charset=latin1' }, dataBuffer: dataBuffer.toString('base64') });

      const { response } = await requestLogs.read('req-1');

      expect(response.data).toBe('café');
      expect(response.dataBuffer).toBe(dataBuffer.toString('base64'));
    });

    it('rebuilds an empty body', async () => {
      await send();
      await requestLogs.storeResponse('req-1', { status: 204, statusText: 'No Content', headers: {}, data: '', dataBuffer: '' });

      expect((await requestLogs.read('req-1')).response).toEqual({ status: 204, statusText: 'No Content', headers: {}, data: '', dataBuffer: '' });
    });

    it('holds back a body over the preview size and marks which log holds it', async () => {
      await send();
      await requestLogs.storeResponse('req-1', responseWithBody('x'.repeat(1024 * 1024 + 1), { headers: { 'content-type': 'text/plain' } }));

      expect((await requestLogs.read('req-1')).response).toMatchObject({
        status: 200,
        data: null,
        dataBuffer: null,
        isBodyHeldBack: true,
        storedRequestUid: 'req-1'
      });
    });

    it('keeps the stored tests when only assertions arrive, and the reverse', async () => {
      await send();

      requestLogs.storeResults('req-1', { assertions: [{ status: 'pass' }] });
      requestLogs.storeResults('req-1', { tests: [{ status: 'fail' }] });

      const log = await requestLogs.read('req-1');
      expect(log.tests).toEqual([{ status: 'fail' }]);
      expect(log.assertions).toEqual([{ status: 'pass' }]);
    });

    it('stores no results for a log that was never opened', () => {
      expect(requestLogs.storeResults('missing', { tests: [{ status: 'pass' }] })).toBe(false);
    });

    it('reports results it cannot store instead of throwing', async () => {
      await send();
      jest.spyOn(database.statements, 'execute').mockImplementation(() => {
        throw new Error('database is locked');
      });

      expect(requestLogs.storeResults('req-1', { tests: [] })).toBe(false);
      expect(console.error).toHaveBeenCalled();
    });

    it('reads the parsed tests and assertions of a log, without reading its files', async () => {
      await send();
      await requestLogs.storeResponse('req-1', responseWithBody('{}'));
      requestLogs.storeResults('req-1', { tests: [{ status: 'pass' }] });
      const findMany = jest.spyOn(database.files, 'findMany');

      expect(requestLogs.readSummary('req-1')).toEqual({
        requestUid: 'req-1',
        tests: [{ status: 'pass' }],
        assertions: null
      });
      expect(requestLogs.readSummary('missing')).toBeNull();
      expect(findMany).not.toHaveBeenCalled();
    });

    it('returns null for a log that does not exist', async () => {
      expect(await requestLogs.read('missing')).toBeNull();
    });
  });

  describe('saving the response body to a file', () => {
    let destination;

    beforeEach(() => {
      destination = path.join(filesDir, 'saved', 'response.json');
      fs.mkdirSync(path.dirname(destination));
    });

    it.each([
      ['spilled to disk', JSON.stringify({ items: Array.from({ length: 20 }, (_, i) => ({ id: i })) })],
      ['kept inline on the row', '{"ok":true}'],
      ['empty', '']
    ])('writes a body %s', async (_, body) => {
      await send();
      await requestLogs.storeResponse('req-1', responseWithBody(body));

      await requestLogs.saveResponseBody('req-1', destination);

      expect(fs.readFileSync(destination, 'utf8')).toBe(body);
    });

    it.each([['only the request was stored', 'req-1'], ['nothing was stored', 'missing']])('fails when %s', async (_, requestUid) => {
      await send();

      await expect(requestLogs.saveResponseBody(requestUid, destination)).rejects.toThrow('could not be found');
      expect(fs.existsSync(destination)).toBe(false);
    });
  });

  describe('clearing views', () => {
    const storeFullLog = async (options) => {
      await send(options);
      await requestLogs.storeResponse(options?.requestUid ?? 'req-1', responseWithBody('y'.repeat(256)));
    };

    it('sweeps a log and its files once no view lists it', async () => {
      await storeFullLog();

      await requestLogs.timeline.clear('col-1', 'item-1');
      await requestLogs.network.clear();

      expect(logUids()).toEqual([]);
      expect(fileCount()).toBe(0);
      expect(fs.readdirSync(filesDir)).toEqual([]);
      expect(await requestLogs.read('req-1')).toBeNull();
    });

    it('keeps the entries when their logs cannot be swept', async () => {
      await send({ requestUid: 'req-1', views: ['timeline'] });
      const execute = database.statements.execute.bind(database.statements);
      jest.spyOn(database.statements, 'execute').mockImplementation((name, params) => {
        if (name === 'delete_unreferenced_request_logs') throw new Error('database is locked');
        return execute(name, params);
      });

      await expect(requestLogs.timeline.clear('col-1', 'item-1')).rejects.toThrow('database is locked');
      database.statements.execute.mockRestore();

      expect(requestLogs.timeline.list({ collectionUid: 'col-1', itemUid: 'item-1', limit: 10, offset: 0 })).toHaveLength(1);
      expect(logUids()).toEqual(['req-1']);
    });

    it('sweeps under secure delete', async () => {
      await storeFullLog();
      withSecureDelete.mockClear();

      await requestLogs.network.clear();

      expect(withSecureDelete).toHaveBeenCalledTimes(1);
    });

    it('lists and clears network entries across workspaces', async () => {
      await send({ requestUid: 'req-1', views: ['network'] });
      await send({ requestUid: 'req-2', views: ['network'], workspaceUid: 'ws-2', createdAt: 2000 });

      expect(requestLogs.network.list({ methods: ['POST'], limit: 10, offset: 0 }).map((row) => row.requestUid)).toEqual(['req-2', 'req-1']);

      await requestLogs.network.clear();

      expect(logUids()).toEqual([]);
    });

    it('clears the runner entries of one collection only', async () => {
      await send({ requestUid: 'run-1', views: ['runner'] });
      await send({ requestUid: 'run-2', views: ['runner'], collectionUid: 'col-2' });

      await requestLogs.runner.clear('col-1');

      expect(logUids()).toEqual(['run-2']);
    });

    it('removes every view of a deleted workspace', async () => {
      await send({ requestUid: 'req-1', views: ['timeline', 'network', 'runner', 'history'] });
      await send({ requestUid: 'req-2', workspaceUid: 'ws-2' });

      await requestLogs.removeWorkspace('ws-1');

      expect(logUids()).toEqual(['req-2']);
    });

    it('drops the session views on start', async () => {
      await send({ requestUid: 'req-1' });
      await send({ requestUid: 'run-1', views: ['runner'] });

      await requestLogs.resetSession();

      expect(logUids()).toEqual([]);
    });

    it('keeps the history when the session views are dropped', async () => {
      await send({ requestUid: 'req-1', views: ['timeline', 'network', 'history'] });
      await send({ requestUid: 'run-1', views: ['runner', 'history'] });

      await requestLogs.resetSession();

      expect(logUids()).toEqual(['req-1', 'run-1']);
      expect(requestLogs.timeline.list({ collectionUid: 'col-1', itemUid: 'item-1', limit: 10, offset: 0 })).toEqual([]);
      expect(requestLogs.history.list({ workspaceUid: 'ws-1', limit: 10 }).map((row) => row.requestUid).sort()).toEqual(['req-1', 'run-1']);
    });

    it('lists, reads and clears the history of a whole workspace', async () => {
      await send({ requestUid: 'req-1', views: ['history'], createdAt: 1 });
      await send({ requestUid: 'req-2', views: ['history'], collectionUid: 'col-2', createdAt: 2 });
      await send({ requestUid: 'other-ws', views: ['history'], workspaceUid: 'ws-2' });

      const list = requestLogs.history.list({ workspaceUid: 'ws-1', limit: 10 });
      expect(list.map((row) => [row.requestUid, row.collectionUid])).toEqual([['req-2', 'col-2'], ['req-1', 'col-1']]);
      expect(requestLogs.history.get({ workspaceUid: 'ws-1', requestUid: 'req-2' })).toMatchObject({ requestUid: 'req-2', collectionUid: 'col-2' });
      expect(requestLogs.history.get({ workspaceUid: 'ws-1', requestUid: 'other-ws' })).toBeUndefined();

      await requestLogs.history.clear('ws-1');

      expect(logUids()).toEqual(['other-ws']);
    });

    it('pages the history by cursor in both directions', async () => {
      await send({ requestUid: 'req-1', views: ['history'], createdAt: 1 });
      await send({ requestUid: 'req-2', views: ['history'], createdAt: 2 });
      await send({ requestUid: 'req-3', views: ['history'], createdAt: 2 });
      await send({ requestUid: 'req-4', views: ['history'], createdAt: 3 });
      const uids = (rows) => rows.map((row) => row.requestUid);

      const first = requestLogs.history.list({ workspaceUid: 'ws-1', limit: 2 });
      expect(uids(first)).toEqual(['req-4', 'req-3']);

      const last = first[first.length - 1];
      const second = requestLogs.history.list({ workspaceUid: 'ws-1', limit: 2, before: { createdAt: last.createdAt, entryId: last.entryId } });
      expect(uids(second)).toEqual(['req-2', 'req-1']);

      const newer = requestLogs.history.listNewer({ workspaceUid: 'ws-1', limit: 2, after: { createdAt: second[0].createdAt, entryId: second[0].entryId } });
      expect(uids(newer)).toEqual(['req-4', 'req-3']);
    });

    it('filters the history of a workspace', async () => {
      await send({ requestUid: 'users', views: ['history'], request: { ...REQUEST, url: 'https://api.example.com/users' }, itemName: 'List users', createdAt: 1 });
      await send({ requestUid: 'discount', views: ['history'], request: { ...REQUEST, method: 'GET', url: 'https://api.example.com/orders?off=50%' }, createdAt: 2 });
      const list = (filters) => requestLogs.history.list({ workspaceUid: 'ws-1', filters, limit: 10 }).map((row) => row.requestUid);

      expect(list(undefined)).toEqual(['discount', 'users']);
      expect(list({ search: 'users' })).toEqual(['users']);
      expect(list({ search: '50%' })).toEqual(['discount']);
      expect(list({ methods: ['GET'] })).toEqual(['discount']);
      expect(list({ statuses: ['none'], createdFrom: 2 })).toEqual(['discount']);
      expect(requestLogs.history.get({ workspaceUid: 'ws-1', filters: { search: 'users' }, requestUid: 'discount' })).toBeUndefined();
    });

    it('keeps the item uid, name and path of a history entry', async () => {
      await send({ requestUid: 'req-1', views: ['history'], itemName: 'Get user', itemPath: ['Users API', 'users'] });

      const entry = requestLogs.history.get({ workspaceUid: 'ws-1', requestUid: 'req-1' });

      expect(entry).toMatchObject({ itemUid: 'item-1', itemName: 'Get user', itemPath: ['Users API', 'users'] });
      expect(requestLogs.history.list({ workspaceUid: 'ws-1', limit: 10 })[0]).toMatchObject({ itemPath: ['Users API', 'users'] });
    });

    it('removes the parts already written when a later part fails to write', async () => {
      await send();
      const filesBefore = fileCount();
      const write = database.files.write.bind(database.files);
      jest.spyOn(database.files, 'write')
        .mockImplementationOnce(write)
        .mockImplementationOnce(write)
        .mockRejectedValueOnce(new Error('disk full'));

      expect(await requestLogs.storeResponse('req-1', responseWithBody('{"token":"abc"}'))).toBe(false);
      const row = raw().prepare('SELECT response_metadata_file_id, response_headers_file_id FROM request_logs').get();
      expect(row).toEqual({ response_metadata_file_id: null, response_headers_file_id: null });
      expect(fileCount()).toBe(filesBefore);
    });

    it('removes the written parts when the log cannot be updated', async () => {
      await send();
      const filesBefore = fileCount();
      const execute = database.statements.execute.bind(database.statements);
      jest.spyOn(database.statements, 'execute').mockImplementation((name, params) => {
        if (name === 'update_request_log') throw new Error('database is locked');
        return execute(name, params);
      });

      expect(await requestLogs.storeResponse('req-1', responseWithBody('{"token":"abc"}'))).toBe(false);
      expect(fileCount()).toBe(filesBefore);
    });

    it('keeps no files for a response whose log was swept while it was in flight', async () => {
      await send();
      await requestLogs.resetSession();

      expect(await requestLogs.storeResponse('req-1', responseWithBody('z'.repeat(256)))).toBe(false);
      expect(fileCount()).toBe(0);
      expect(fs.readdirSync(filesDir)).toEqual([]);
    });
  });
});
