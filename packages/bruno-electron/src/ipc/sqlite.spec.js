jest.mock('electron', () => ({
  ipcMain: { handle: jest.fn() }
}));

jest.mock('../services/sqlite', () => ({ getStatements: jest.fn(), transaction: jest.fn((callback) => callback()) }));
jest.mock('../services/runner-exchange', () => ({
  runnerExchanges: { read: jest.fn(), clearForCollection: jest.fn() }
}));
jest.mock('../app/recent-collections', () => ({ removeDeletedAndListRecentCollections: jest.fn() }));
jest.mock('../store/preferences', () => ({ getPreferences: () => ({ response: { maxPreviewSizeMB: 10 } }) }));
jest.mock('../services/request-exchange', () => ({ requestExchanges: { read: jest.fn(), sweep: jest.fn() } }));
jest.mock('../services/single-request-entries', () => ({
  singleRequestEntries: { clearTimeline: jest.fn(), clearNetwork: jest.fn() }
}));

const { ipcMain } = require('electron');
const { getStatements } = require('../services/sqlite');
const { runnerExchanges } = require('../services/runner-exchange');
const { removeDeletedAndListRecentCollections } = require('../app/recent-collections');
const { requestExchanges } = require('../services/request-exchange');
const { singleRequestEntries } = require('../services/single-request-entries');
const { registerSqliteIpc } = require('./sqlite');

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
      'datastore:runner_responses:get_runner_response',
      'datastore:runner_responses:delete_runner_responses_for_collection',
      'datastore:recent_collections:list_recent_collections',
      'datastore:request_exchanges:get_request_exchange',
      'datastore:single_request_entries:list_timeline_single_request_entries',
      'datastore:single_request_entries:list_network_single_request_entries',
      'datastore:single_request_entries:clear_timeline_single_request_entries',
      'datastore:single_request_entries:clear_network_single_request_entries'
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

  describe('get_runner_response', () => {
    const channel = 'datastore:runner_responses:get_runner_response';

    beforeEach(() => {
      runnerExchanges.read.mockReset().mockResolvedValue('exchange');
    });

    it('returns the exchange rebuilt from the row and its files', async () => {
      expect(await invoke(channel, { request_uid: 'run-1', extra: 'ignored' })).toBe('exchange');
      expect(runnerExchanges.read).toHaveBeenCalledWith('run-1', 10);
    });

    it('forwards the max preview size the renderer asks for', async () => {
      await invoke(channel, { request_uid: 'run-1', max_preview_size_mb: 3 });
      expect(runnerExchanges.read).toHaveBeenCalledWith('run-1', 3);
    });

    it('caps the max preview size at 500 MB', async () => {
      await invoke(channel, { request_uid: 'run-1', max_preview_size_mb: 2048 });
      expect(runnerExchanges.read).toHaveBeenCalledWith('run-1', 500);
    });

    it.each([undefined, null, '5', 'abc', 0, -1, NaN, Infinity])('uses the stored preference when the renderer sends %p', async (size) => {
      await invoke(channel, { request_uid: 'run-1', max_preview_size_mb: size });
      expect(runnerExchanges.read).toHaveBeenCalledWith('run-1', 10);
    });

    it.each([undefined, {}, { request_uid: '' }, { request_uid: 42 }, { request_uid: { id: 'x' } }])(
      'rejects %p without touching the database',
      (params) => {
        expect(() => invoke(channel, params)).toThrow('request_uid must be a non-empty string');
        expect(runnerExchanges.read).not.toHaveBeenCalled();
      }
    );
  });

  describe('delete_runner_responses_for_collection', () => {
    const channel = 'datastore:runner_responses:delete_runner_responses_for_collection';

    beforeEach(() => {
      runnerExchanges.clearForCollection.mockReset().mockResolvedValue(undefined);
    });

    it('clears the rows and their files by collection uid only', async () => {
      await invoke(channel, { collection_uid: 'col-1', extra: 'ignored' });
      expect(runnerExchanges.clearForCollection).toHaveBeenCalledWith('col-1');
    });

    it.each([undefined, {}, { collection_uid: '' }, { collection_uid: 42 }])(
      'rejects %p without touching the database',
      (params) => {
        expect(() => invoke(channel, params)).toThrow('collection_uid must be a non-empty string');
        expect(runnerExchanges.clearForCollection).not.toHaveBeenCalled();
      }
    );
  });

  describe('list_recent_collections', () => {
    const channel = 'datastore:recent_collections:list_recent_collections';

    beforeEach(() => {
      removeDeletedAndListRecentCollections.mockReset();
    });

    it('returns the rows left once deleted collections are removed, ignoring what the window sends', async () => {
      const rows = [
        { path: '/projects/orders', name: 'Orders API', updatedAt: 2 },
        { path: '/projects/users', name: 'Users API', updatedAt: 1 }
      ];
      removeDeletedAndListRecentCollections.mockResolvedValue(rows);

      await expect(invoke(channel, { max_rows: 1000 })).resolves.toBe(rows);
      expect(removeDeletedAndListRecentCollections).toHaveBeenCalledWith();
    });

    it('surfaces the error when the rows cannot be read', async () => {
      removeDeletedAndListRecentCollections.mockRejectedValue(
        new Error('The database is unavailable, cannot run statement "list_recent_collections"')
      );

      await expect(invoke(channel)).rejects.toThrow('The database is unavailable');
    });
  });

  describe('get_request_exchange', () => {
    const channel = 'datastore:request_exchanges:get_request_exchange';

    beforeEach(() => {
      requestExchanges.read.mockReset().mockResolvedValue('exchange');
    });

    it('returns the exchange rebuilt from the row and its files', async () => {
      expect(await invoke(channel, { request_uid: 'req-1', extra: 'ignored' })).toBe('exchange');
      expect(requestExchanges.read).toHaveBeenCalledWith('req-1');
    });

    it.each([undefined, {}, { request_uid: '' }, { request_uid: 42 }])(
      'rejects %p without touching the database',
      (params) => {
        expect(() => invoke(channel, params)).toThrow('request_uid must be a non-empty string');
        expect(requestExchanges.read).not.toHaveBeenCalled();
      }
    );
  });

  describe.each([
    ['timeline', { collection_uid: 'col-1', item_uid: 'item-1' }],
    ['network', { workspace_uid: 'ws-1' }]
  ])('list_%s_single_request_entries', (view, scope) => {
    const channel = `datastore:single_request_entries:list_${view}_single_request_entries`;
    const statement = `list_${view}_single_request_entries`;

    it('reads one page of the view', () => {
      expect(invoke(channel, { ...scope, offset: 40, limit: 20, extra: 'ignored' })).toBe('result');
      expect(statements.execute).toHaveBeenCalledWith(statement, { ...scope, offset: 40, limit: 20 });
    });

    it('accepts the first page and the largest page length', () => {
      invoke(channel, { ...scope, offset: 0, limit: 200 });
      expect(statements.execute).toHaveBeenCalledWith(statement, { ...scope, offset: 0, limit: 200 });
    });

    it.each([undefined, null, -1, 1.5, '0', 2 ** 53])('rejects the offset %p', (offset) => {
      expect(() => invoke(channel, { ...scope, offset, limit: 20 })).toThrow('offset must be a non-negative integer');
      expect(statements.execute).not.toHaveBeenCalled();
    });

    it.each([undefined, 0, 201, 1.5, '20'])('rejects the limit %p', (limit) => {
      expect(() => invoke(channel, { ...scope, offset: 0, limit })).toThrow('limit must be an integer from 1 to 200');
      expect(statements.execute).not.toHaveBeenCalled();
    });
  });

  it.each([
    ['timeline', { item_uid: 'item-1' }, 'collection_uid'],
    ['timeline', { collection_uid: 'col-1' }, 'item_uid'],
    ['timeline', { collection_uid: 'col-1', item_uid: '' }, 'item_uid'],
    ['network', {}, 'workspace_uid']
  ])('rejects a %s page without a valid scope %p', (view, scope, name) => {
    const channel = `datastore:single_request_entries:list_${view}_single_request_entries`;

    expect(() => invoke(channel, { ...scope, offset: 0, limit: 20 })).toThrow(`${name} must be a non-empty string`);
    expect(statements.execute).not.toHaveBeenCalled();
  });

  describe.each([
    ['timeline', { collection_uid: 'col-1', item_uid: 'item-1' }, () => singleRequestEntries.clearTimeline, ['col-1', 'item-1']]
  ])('clear_%s_single_request_entries', (view, scope, getClear, args) => {
    const channel = `datastore:single_request_entries:clear_${view}_single_request_entries`;
    let clear;

    beforeEach(() => {
      clear = getClear();
      clear.mockReset();
      requestExchanges.sweep.mockReset().mockResolvedValue(undefined);
      mainWindow.webContents.send.mockReset();
    });

    it('clears the view by its scope only, sweeps and then notifies the renderer', async () => {
      await invoke(channel, { ...scope, extra: 'ignored' });

      expect(clear).toHaveBeenCalledWith(...args);
      expect(requestExchanges.sweep).toHaveBeenCalledTimes(1);
      expect(mainWindow.webContents.send).toHaveBeenCalledWith('main:request-exchanges-changed');
    });

    it('does not notify the renderer when the clear fails', async () => {
      requestExchanges.sweep.mockRejectedValue(new Error('disk full'));

      await expect(invoke(channel, scope)).rejects.toThrow('disk full');
      expect(mainWindow.webContents.send).not.toHaveBeenCalled();
    });

    it.each([undefined, {}, { collection_uid: '' }])('rejects %p without touching the database', (params) => {
      expect(() => invoke(channel, params)).toThrow('collection_uid must be a non-empty string');
      expect(clear).not.toHaveBeenCalled();
    });
  });

  it('rejects a timeline clear without an item uid', () => {
    singleRequestEntries.clearTimeline.mockReset();

    expect(() => invoke('datastore:single_request_entries:clear_timeline_single_request_entries', { collection_uid: 'col-1' }))
      .toThrow('item_uid must be a non-empty string');
    expect(singleRequestEntries.clearTimeline).not.toHaveBeenCalled();
  });

  describe('clear_network_single_request_entries', () => {
    const channel = 'datastore:single_request_entries:clear_network_single_request_entries';

    beforeEach(() => {
      singleRequestEntries.clearNetwork.mockReset();
      requestExchanges.sweep.mockReset().mockResolvedValue(undefined);
      mainWindow.webContents.send.mockReset();
    });

    it('clears the network view of the workspace and then notifies the renderer', async () => {
      await invoke(channel, { workspace_uid: 'ws-1', collection_uid: 'ignored' });

      expect(singleRequestEntries.clearNetwork).toHaveBeenCalledWith('ws-1');
      expect(mainWindow.webContents.send).toHaveBeenCalledWith('main:request-exchanges-changed');
    });

    it('rejects a clear without a workspace uid', () => {
      expect(() => invoke(channel, {})).toThrow('workspace_uid must be a non-empty string');
      expect(singleRequestEntries.clearNetwork).not.toHaveBeenCalled();
    });
  });
});
