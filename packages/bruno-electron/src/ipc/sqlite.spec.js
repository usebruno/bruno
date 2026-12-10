jest.mock('electron', () => ({
  ipcMain: { handle: jest.fn() }
}));

jest.mock('../services/sqlite', () => ({ getStatements: jest.fn() }));
jest.mock('../services/recent-collections', () => ({ list: jest.fn() }));
jest.mock('../store/preferences', () => ({ getPreferences: () => ({ response: { maxPreviewSizeMB: 10 } }) }));
jest.mock('../services/request-logs', () => ({
  requestLogs: {
    read: jest.fn(),
    timeline: { list: jest.fn(), clear: jest.fn() },
    network: { list: jest.fn(), clear: jest.fn() },
    runner: { clear: jest.fn() }
  }
}));

const { ipcMain } = require('electron');
const { getStatements } = require('../services/sqlite');
const recentCollections = require('../services/recent-collections');
const { requestLogs } = require('../services/request-logs');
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
      'datastore:runner_entries:delete_collection_runner_entries',
      'datastore:recent_collections:list_recent_collections',
      'datastore:request_logs:get_request_log',
      'datastore:timeline_entries:list_timeline_entries',
      'datastore:network_entries:list_network_entries',
      'datastore:timeline_entries:delete_item_timeline_entries',
      'datastore:network_entries:delete_all_network_entries'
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

  describe('list_recent_collections', () => {
    const channel = 'datastore:recent_collections:list_recent_collections';

    beforeEach(() => {
      recentCollections.list.mockReset();
    });

    it('returns the rows the service lists, ignoring what the window sends', () => {
      const rows = [
        { path: '/projects/orders', name: 'Orders API', usedAt: 2, lastEvent: 'opened' },
        { path: '/projects/users', name: 'Users API', usedAt: 1, lastEvent: 'closed' }
      ];
      recentCollections.list.mockReturnValue(rows);

      expect(invoke(channel, { max_rows: 1000 })).toBe(rows);
      expect(recentCollections.list).toHaveBeenCalledWith();
    });

    it('surfaces the error when the rows cannot be read', () => {
      recentCollections.list.mockImplementation(() => {
        throw new Error('The database is unavailable, cannot run statement "list_recent_collections"');
      });

      expect(() => invoke(channel)).toThrow('The database is unavailable');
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
    ['network', 'datastore:network_entries:list_network_entries', {}, {}]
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

  describe.each([
    ['timeline', 'datastore:timeline_entries:delete_item_timeline_entries', { collection_uid: 'col-1', item_uid: 'item-1' }, ['col-1', 'item-1']],
    ['network', 'datastore:network_entries:delete_all_network_entries', {}, []]
  ])('clearing %s entries', (view, channel, scope, args) => {
    let clear;

    beforeEach(() => {
      clear = requestLogs[view].clear;
      clear.mockReset().mockResolvedValue(undefined);
      mainWindow.webContents.send.mockReset();
    });

    it('clears the view by its scope only and then notifies the renderer', async () => {
      await invoke(channel, { ...scope, extra: 'ignored' });

      expect(clear).toHaveBeenCalledWith(...args);
      expect(mainWindow.webContents.send).toHaveBeenCalledWith('main:request-logs-changed');
    });

    it('does not notify the renderer when the clear fails', async () => {
      clear.mockRejectedValue(new Error('disk full'));

      await expect(invoke(channel, scope)).rejects.toThrow('disk full');
      expect(mainWindow.webContents.send).not.toHaveBeenCalled();
    });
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
