jest.mock('electron', () => ({
  ipcMain: { handle: jest.fn() }
}));

jest.mock('../services/sqlite', () => ({ getStatements: jest.fn() }));
jest.mock('../store/preferences', () => ({ getPreferences: () => ({ response: { maxPreviewSizeMB: 10 } }) }));
jest.mock('../services/request-logs', () => ({
  requestLogs: {
    read: jest.fn(),
    readSummary: jest.fn(),
    timeline: { list: jest.fn(), get: jest.fn(), clear: jest.fn() },
    network: { list: jest.fn(), get: jest.fn(), clear: jest.fn() },
    runner: { clear: jest.fn(), list: jest.fn(), get: jest.fn() },
    history: { list: jest.fn(), listNewer: jest.fn(), get: jest.fn(), clear: jest.fn() }
  }
}));

const { ipcMain } = require('electron');
const { getStatements } = require('../services/sqlite');
const { requestLogs } = require('../services/request-logs');
const { registerSqliteIpc, notifyIfStored } = require('./sqlite');

const NO_HISTORY_FILTERS = { search: null, methods: [], protocols: [], statuses: [], collectionUids: [], createdFrom: null, createdTo: null };

describe('registerSqliteIpc', () => {
  let statements;
  let handlers;
  const mainWindow = { webContents: { send: jest.fn() } };

  const invoke = (channel, ...args) => handlers.get(channel)({}, ...args);

  beforeEach(() => {
    ipcMain.handle.mockReset();
    statements = { execute: jest.fn(() => 'result') };
    getStatements.mockReturnValue(statements);
    registerSqliteIpc(mainWindow);
    handlers = new Map(ipcMain.handle.mock.calls);
  });

  it('registers one channel per exposed statement', () => {
    expect([...handlers.keys()]).toEqual([
      'datastore:file-index:file_index_size',
      'datastore:file-index:file_index_clear',
      'datastore:runner_entries:delete_collection_runner_entries',
      'datastore:request_logs:get_request_log',
      'datastore:request_logs:get_request_log_summary',
      'datastore:runner_entries:list_runner_entries',
      'datastore:runner_entries:get_runner_entry',
      'datastore:timeline_entries:list_timeline_entries',
      'datastore:timeline_entries:get_timeline_entry',
      'datastore:network_entries:list_network_entries',
      'datastore:network_entries:get_network_entry',
      'datastore:timeline_entries:delete_item_timeline_entries',
      'datastore:network_entries:delete_all_network_entries',
      'datastore:history_entries:list_history_entries',
      'datastore:history_entries:list_newer_history_entries',
      'datastore:history_entries:get_history_entry',
      'datastore:history_entries:delete_workspace_history_entries'
    ]);
  });

  it('reads the file index size as a plain byte count', () => {
    statements.execute.mockReturnValue({ bytes: 4096 });
    expect(invoke('datastore:file-index:file_index_size')).toBe(4096);
    expect(statements.execute).toHaveBeenCalledWith('file_index_size');
  });

  it('returns 0 when the file index size row is missing', () => {
    statements.execute.mockReturnValue(undefined);
    expect(invoke('datastore:file-index:file_index_size')).toBe(0);
  });

  it('clears the file index', () => {
    expect(invoke('datastore:file-index:file_index_clear')).toBe('result');
    expect(statements.execute).toHaveBeenCalledWith('file_index_clear');
  });

  it('looks the statements up on every call', () => {
    const replacement = { execute: jest.fn(() => ({ bytes: 128 })) };
    getStatements.mockReturnValue(replacement);

    expect(invoke('datastore:file-index:file_index_size')).toBe(128);
    expect(statements.execute).not.toHaveBeenCalled();
  });

  it('surfaces the error when the database is unavailable', () => {
    getStatements.mockReturnValue({
      execute: () => {
        throw new Error('The database is unavailable, cannot run statement "file_index_size"');
      }
    });

    expect(() => invoke('datastore:file-index:file_index_size')).toThrow('The database is unavailable');
  });

  describe('delete_collection_runner_entries', () => {
    const channel = 'datastore:runner_entries:delete_collection_runner_entries';

    beforeEach(() => {
      requestLogs.runner.clear.mockReset().mockResolvedValue(undefined);
    });

    it('clears the runner entries of the collection', async () => {
      await invoke(channel, { collection_uid: 'col-1', extra: 'ignored' });

      expect(requestLogs.runner.clear).toHaveBeenCalledWith('col-1');
    });

    it.each([undefined, {}, { collection_uid: '' }, { collection_uid: 42 }])(
      'rejects %p without touching the database',
      (params) => {
        expect(() => invoke(channel, params)).toThrow('collection_uid must be a non-empty string');
        expect(requestLogs.runner.clear).not.toHaveBeenCalled();
      }
    );
  });

  describe('get_request_log_summary', () => {
    const channel = 'datastore:request_logs:get_request_log_summary';

    beforeEach(() => {
      requestLogs.readSummary.mockReset().mockReturnValue('summary');
    });

    it('reads the summary of one log', () => {
      expect(invoke(channel, { request_uid: 'req-1', extra: 'ignored' })).toBe('summary');
      expect(requestLogs.readSummary).toHaveBeenCalledWith('req-1');
    });

    it.each([undefined, {}, { request_uid: '' }, { request_uid: 42 }])('rejects %p without touching the database', (params) => {
      expect(() => invoke(channel, params)).toThrow('request_uid must be a non-empty string');
      expect(requestLogs.readSummary).not.toHaveBeenCalled();
    });
  });

  describe('runner entries', () => {
    const RUN = { workspace_uid: 'ws-1', collection_uid: 'col-1', iteration_index: 0 };
    const RUN_ARGS = { workspaceUid: 'ws-1', collectionUid: 'col-1', iterationIndex: 0 };

    beforeEach(() => {
      requestLogs.runner.list.mockReset().mockReturnValue('rows');
      requestLogs.runner.get.mockReset().mockReturnValue('row');
    });

    it('lists a page of one run', () => {
      expect(invoke('datastore:runner_entries:list_runner_entries', { ...RUN, offset: 0, limit: 200, extra: 'ignored' })).toBe('rows');
      expect(requestLogs.runner.list).toHaveBeenCalledWith({ ...RUN_ARGS, offset: 0, limit: 200 });
    });

    it('reads one request of a run', () => {
      expect(invoke('datastore:runner_entries:get_runner_entry', { ...RUN, request_uid: 'run-1' })).toBe('row');
      expect(requestLogs.runner.get).toHaveBeenCalledWith({ ...RUN_ARGS, requestUid: 'run-1' });
    });

    it.each([
      [{ ...RUN, workspace_uid: '' }, 'workspace_uid'],
      [{ ...RUN, collection_uid: undefined }, 'collection_uid'],
      [{ ...RUN, iteration_index: undefined }, 'iteration_index'],
      [{ ...RUN, iteration_index: -1 }, 'iteration_index'],
      [{ ...RUN, iteration_index: 1.5 }, 'iteration_index']
    ])('rejects a run of %p without touching the database', (params, name) => {
      expect(() => invoke('datastore:runner_entries:list_runner_entries', { ...params, offset: 0, limit: 10 })).toThrow(name);
      expect(() => invoke('datastore:runner_entries:get_runner_entry', { ...params, request_uid: 'run-1' })).toThrow(name);
      expect(requestLogs.runner.list).not.toHaveBeenCalled();
      expect(requestLogs.runner.get).not.toHaveBeenCalled();
    });
  });

  describe('get_request_log', () => {
    const channel = 'datastore:request_logs:get_request_log';

    beforeEach(() => {
      requestLogs.read.mockReset().mockResolvedValue('log');
    });

    it('returns the log rebuilt from the row and its files', async () => {
      expect(await invoke(channel, { request_uid: 'req-1', extra: 'ignored' })).toBe('log');
      expect(requestLogs.read).toHaveBeenCalledWith('req-1', { maxPreviewSizeMB: 10 });
    });

    it('passes the max preview size the window asks for', async () => {
      await invoke(channel, { request_uid: 'req-1', max_preview_size_mb: 3 });

      expect(requestLogs.read).toHaveBeenCalledWith('req-1', { maxPreviewSizeMB: 3 });
    });

    it.each([0, -1, 'big', Infinity])('falls back to the preference for the max preview size %p', async (size) => {
      await invoke(channel, { request_uid: 'req-1', max_preview_size_mb: size });

      expect(requestLogs.read).toHaveBeenCalledWith('req-1', { maxPreviewSizeMB: 10 });
    });

    it.each([undefined, {}, { request_uid: '' }, { request_uid: 42 }])(
      'rejects %p without touching the database',
      (params) => {
        expect(() => invoke(channel, params)).toThrow('request_uid must be a non-empty string');
        expect(requestLogs.read).not.toHaveBeenCalled();
      }
    );
  });

  describe.each([
    ['timeline', 'datastore:timeline_entries:list_timeline_entries', { collection_uid: 'col-1', item_uid: 'item-1' }, { collectionUid: 'col-1', itemUid: 'item-1' }],
    ['network', 'datastore:network_entries:list_network_entries', { methods: ['GET'] }, { methods: ['GET'] }]
  ])('listing %s entries', (view, channel, scope, uids) => {
    let list;

    beforeEach(() => {
      list = requestLogs[view].list;
      list.mockReset().mockReturnValue('rows');
    });

    it('reads one page of the view', () => {
      expect(invoke(channel, { ...scope, offset: 40, limit: 20, extra: 'ignored' })).toBe('rows');
      expect(list).toHaveBeenCalledWith({ ...uids, offset: 40, limit: 20 });
    });

    it('accepts the first page and the largest page length', () => {
      invoke(channel, { ...scope, offset: 0, limit: 200 });
      expect(list).toHaveBeenCalledWith({ ...uids, offset: 0, limit: 200 });
    });

    it.each([undefined, null, -1, 1.5, '0', 2 ** 53])('rejects the offset %p', (offset) => {
      expect(() => invoke(channel, { ...scope, offset, limit: 20 })).toThrow('offset must be a non-negative integer');
      expect(list).not.toHaveBeenCalled();
    });

    it.each([undefined, 0, 201, 1.5, '20'])('rejects the limit %p', (limit) => {
      expect(() => invoke(channel, { ...scope, offset: 0, limit })).toThrow('limit must be an integer from 1 to 200');
      expect(list).not.toHaveBeenCalled();
    });
  });

  it.each([
    ['datastore:timeline_entries:list_timeline_entries', { item_uid: 'item-1' }, 'collection_uid'],
    ['datastore:timeline_entries:list_timeline_entries', { collection_uid: 'col-1' }, 'item_uid'],
    ['datastore:timeline_entries:list_timeline_entries', { collection_uid: 'col-1', item_uid: '' }, 'item_uid']
  ])('rejects a page of %s without a valid scope %p', (channel, scope, name) => {
    expect(() => invoke(channel, { ...scope, offset: 0, limit: 20 })).toThrow(`${name} must be a non-empty string`);
  });

  it('reads one entry of the item timeline', () => {
    requestLogs.timeline.get.mockReset().mockReturnValue('row');

    expect(invoke('datastore:timeline_entries:get_timeline_entry', { collection_uid: 'col-1', item_uid: 'item-1', request_uid: 'req-1' })).toBe('row');
    expect(requestLogs.timeline.get).toHaveBeenCalledWith({ collectionUid: 'col-1', itemUid: 'item-1', requestUid: 'req-1' });
  });

  it.each([
    [{ item_uid: 'item-1', request_uid: 'req-1' }, 'collection_uid'],
    [{ collection_uid: 'col-1', request_uid: 'req-1' }, 'item_uid'],
    [{ collection_uid: 'col-1', item_uid: 'item-1', request_uid: '' }, 'request_uid']
  ])('rejects a timeline entry read of %p', (params, name) => {
    requestLogs.timeline.get.mockReset();

    expect(() => invoke('datastore:timeline_entries:get_timeline_entry', params)).toThrow(`${name} must be a non-empty string`);
    expect(requestLogs.timeline.get).not.toHaveBeenCalled();
  });

  it('reads one network entry of the enabled methods', () => {
    requestLogs.network.get.mockReset().mockReturnValue('row');

    expect(invoke('datastore:network_entries:get_network_entry', { methods: ['GET'], request_uid: 'req-1' })).toBe('row');
    expect(requestLogs.network.get).toHaveBeenCalledWith({ methods: ['GET'], requestUid: 'req-1' });
  });

  it.each([
    [{ request_uid: 'req-1' }, 'methods must be a list of at most 32 method names'],
    [{ methods: ['GET'] }, 'request_uid must be a non-empty string']
  ])('rejects a network entry read of %p', (params, message) => {
    requestLogs.network.get.mockReset();

    expect(() => invoke('datastore:network_entries:get_network_entry', params)).toThrow(message);
    expect(requestLogs.network.get).not.toHaveBeenCalled();
  });

  it('lists network entries with no method enabled', () => {
    requestLogs.network.list.mockReset().mockReturnValue([]);

    expect(invoke('datastore:network_entries:list_network_entries', { methods: [], offset: 0, limit: 20 })).toEqual([]);
    expect(requestLogs.network.list).toHaveBeenCalledWith({ methods: [], offset: 0, limit: 20 });
  });

  it.each([undefined, 'GET', [''], [1], Array(33).fill('GET')])('rejects a page of network entries with the methods %p', (methods) => {
    requestLogs.network.list.mockReset();

    expect(() => invoke('datastore:network_entries:list_network_entries', { methods, offset: 0, limit: 20 })).toThrow('methods must be a list of at most 32 method names');
    expect(requestLogs.network.list).not.toHaveBeenCalled();
  });

  describe.each([
    ['timeline', 'datastore:timeline_entries:delete_item_timeline_entries', { collection_uid: 'col-1', item_uid: 'item-1' }, ['col-1', 'item-1']],
    ['network', 'datastore:network_entries:delete_all_network_entries', {}, []],
    ['history', 'datastore:history_entries:delete_workspace_history_entries', { workspace_uid: 'ws-1' }, ['ws-1']]
  ])('clearing %s entries', (view, channel, scope, args) => {
    let clear;

    beforeEach(() => {
      clear = requestLogs[view].clear;
      clear.mockReset().mockResolvedValue(undefined);
      mainWindow.webContents.send.mockReset();
    });

    it('clears the view by its scope only and then notifies the renderer without naming a request', async () => {
      await invoke(channel, { ...scope, extra: 'ignored' });

      expect(clear).toHaveBeenCalledWith(...args);
      expect(mainWindow.webContents.send).toHaveBeenCalledWith('main:request-logs-changed', undefined);
    });

    it('does not notify the renderer when the clear fails', async () => {
      clear.mockRejectedValue(new Error('disk full'));

      await expect(invoke(channel, scope)).rejects.toThrow('disk full');
      expect(mainWindow.webContents.send).not.toHaveBeenCalled();
    });
  });

  it('reads one entry of a workspace history', () => {
    requestLogs.history.get.mockReset().mockReturnValue('row');

    expect(invoke('datastore:history_entries:get_history_entry', { workspace_uid: 'ws-1', request_uid: 'req-1', statuses: ['5xx'] })).toBe('row');
    expect(requestLogs.history.get).toHaveBeenCalledWith({ workspaceUid: 'ws-1', requestUid: 'req-1', filters: { ...NO_HISTORY_FILTERS, statuses: ['5xx'] } });
  });

  describe('paging history entries', () => {
    const scope = { workspace_uid: 'ws-1' };

    beforeEach(() => {
      requestLogs.history.list.mockReset().mockReturnValue('rows');
      requestLogs.history.listNewer.mockReset().mockReturnValue('newer');
    });

    it('reads the newest page without a cursor', () => {
      expect(invoke('datastore:history_entries:list_history_entries', { ...scope, limit: 200, extra: 'ignored' })).toBe('rows');
      expect(requestLogs.history.list).toHaveBeenCalledWith({ workspaceUid: 'ws-1', filters: NO_HISTORY_FILTERS, before: undefined, limit: 200 });
    });

    it('reads the page older than a cursor', () => {
      invoke('datastore:history_entries:list_history_entries', { ...scope, before_created_at: 1000, before_entry_id: 7, limit: 20 });
      expect(requestLogs.history.list).toHaveBeenCalledWith({ workspaceUid: 'ws-1', filters: NO_HISTORY_FILTERS, before: { createdAt: 1000, entryId: 7 }, limit: 20 });
    });

    it('reads the page newer than a cursor', () => {
      expect(invoke('datastore:history_entries:list_newer_history_entries', { ...scope, after_created_at: 1000, after_entry_id: 7, limit: 20 })).toBe('newer');
      expect(requestLogs.history.listNewer).toHaveBeenCalledWith({ workspaceUid: 'ws-1', filters: NO_HISTORY_FILTERS, after: { createdAt: 1000, entryId: 7 }, limit: 20 });
    });

    it.each([
      [{ before_created_at: 1000 }, 'before_entry_id must be a non-negative integer'],
      [{ before_entry_id: 7 }, 'before_created_at must be a non-negative integer'],
      [{ before_created_at: -1, before_entry_id: 7 }, 'before_created_at must be a non-negative integer'],
      [{ before_created_at: 1000, before_entry_id: '7' }, 'before_entry_id must be a non-negative integer']
    ])('rejects the older cursor %p', (cursor, message) => {
      expect(() => invoke('datastore:history_entries:list_history_entries', { ...scope, ...cursor, limit: 20 })).toThrow(message);
      expect(requestLogs.history.list).not.toHaveBeenCalled();
    });

    it.each([
      [{}, 'after_created_at must be a non-negative integer'],
      [{ after_created_at: 1000 }, 'after_entry_id must be a non-negative integer'],
      [{ after_created_at: 1.5, after_entry_id: 7 }, 'after_created_at must be a non-negative integer']
    ])('rejects the newer cursor %p', (cursor, message) => {
      expect(() => invoke('datastore:history_entries:list_newer_history_entries', { ...scope, ...cursor, limit: 20 })).toThrow(message);
      expect(requestLogs.history.listNewer).not.toHaveBeenCalled();
    });

    it.each([undefined, 0, 201, 1.5, '20'])('rejects the limit %p', (limit) => {
      expect(() => invoke('datastore:history_entries:list_history_entries', { ...scope, limit })).toThrow('limit must be an integer from 1 to 200');
      expect(() => invoke('datastore:history_entries:list_newer_history_entries', { ...scope, after_created_at: 1, after_entry_id: 1, limit })).toThrow('limit must be an integer from 1 to 200');
    });
  });

  it.each([
    ['datastore:history_entries:list_history_entries', { limit: 20 }, 'workspace_uid'],
    ['datastore:history_entries:list_newer_history_entries', { after_created_at: 1, after_entry_id: 1, limit: 20 }, 'workspace_uid'],
    ['datastore:history_entries:get_history_entry', { request_uid: 'req-1' }, 'workspace_uid'],
    ['datastore:history_entries:get_history_entry', { workspace_uid: 'ws-1' }, 'request_uid'],
    ['datastore:history_entries:delete_workspace_history_entries', {}, 'workspace_uid']
  ])('rejects %s without a valid %p', (channel, params, name) => {
    expect(() => invoke(channel, params)).toThrow(`${name} must be a non-empty string`);
  });

  it('passes every history filter through', () => {
    requestLogs.history.list.mockReset().mockReturnValue('rows');

    invoke('datastore:history_entries:list_history_entries', {
      workspace_uid: 'ws-1',
      search: 'users',
      methods: ['GET'],
      protocols: ['http', 'graphql'],
      statuses: ['2xx', 'none'],
      collection_uids: ['col-1'],
      created_from: 10,
      created_to: 20,
      limit: 20
    });

    expect(requestLogs.history.list).toHaveBeenCalledWith({
      workspaceUid: 'ws-1',
      filters: { search: 'users', methods: ['GET'], protocols: ['http', 'graphql'], statuses: ['2xx', 'none'], collectionUids: ['col-1'], createdFrom: 10, createdTo: 20 },
      limit: 20
    });
  });

  it.each([
    [{ search: 42 }, 'search must be a string'],
    [{ search: 'x'.repeat(201) }, 'search must be a string'],
    [{ methods: 'GET' }, 'methods must be a list'],
    [{ protocols: ['ftp'] }, 'protocols must be a list'],
    [{ statuses: ['200'] }, 'statuses must be a list'],
    [{ collection_uids: [''] }, 'collection_uids must be a list'],
    [{ created_from: -1 }, 'created_from must be a non-negative integer'],
    [{ created_to: 1.5 }, 'created_to must be a non-negative integer']
  ])('rejects the history filter %p', (filters, message) => {
    expect(() => invoke('datastore:history_entries:list_history_entries', { workspace_uid: 'ws-1', ...filters, limit: 20 })).toThrow(message);
  });

  it.each([
    ['datastore:timeline_entries:delete_item_timeline_entries', {}, 'collection_uid'],
    ['datastore:timeline_entries:delete_item_timeline_entries', { collection_uid: 'col-1' }, 'item_uid']
  ])('rejects a timeline clear on %s without a valid scope %p', (channel, scope, name) => {
    requestLogs.timeline.clear.mockReset();

    expect(() => invoke(channel, scope)).toThrow(`${name} must be a non-empty string`);
    expect(requestLogs.timeline.clear).not.toHaveBeenCalled();
  });
});

describe('notifyIfStored', () => {
  const windowWith = (isDestroyed) => ({ isDestroyed: () => isDestroyed, webContents: { send: jest.fn() } });

  it('tells the renderer which request log changed once something was stored', () => {
    const mainWindow = windowWith(false);

    notifyIfStored(mainWindow, true, { requestUid: 'req-1' });

    expect(mainWindow.webContents.send).toHaveBeenCalledWith('main:request-logs-changed', { requestUid: 'req-1' });
  });

  it.each([
    ['nothing was stored', false, false],
    ['the window is gone', true, true]
  ])('stays quiet when %s', (_, stored, isDestroyed) => {
    const mainWindow = windowWith(isDestroyed);

    notifyIfStored(mainWindow, stored, { requestUid: 'req-1' });

    expect(mainWindow.webContents.send).not.toHaveBeenCalled();
  });
});
