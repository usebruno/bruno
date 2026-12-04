jest.mock('electron', () => ({
  ipcMain: { handle: jest.fn() }
}));

jest.mock('../services/sqlite', () => ({ getStatements: jest.fn() }));
jest.mock('../services/runner-exchange', () => ({ readRunnerExchange: jest.fn(), clearRunnerResponses: jest.fn() }));
jest.mock('../services/recent-collections', () => ({ list: jest.fn() }));
jest.mock('../services/request-history', () => ({ getRequestHistory: jest.fn(), deleteRequestHistory: jest.fn() }));
jest.mock('../store/preferences', () => ({ getPreferences: () => ({ response: { maxPreviewSizeMB: 10 } }) }));

const { ipcMain } = require('electron');
const { getStatements } = require('../services/sqlite');
const { readRunnerExchange, clearRunnerResponses } = require('../services/runner-exchange');
const recentCollections = require('../services/recent-collections');
const { getRequestHistory, deleteRequestHistory } = require('../services/request-history');
const { registerSqliteIpc, handleGetRequestHistory, handleDeleteRequestHistory } = require('./sqlite');

describe('registerSqliteIpc', () => {
  let statements;
  let handlers;

  const invoke = (channel, ...args) => handlers.get(channel)({}, ...args);

  beforeEach(() => {
    ipcMain.handle.mockReset();
    statements = { execute: jest.fn(() => 'result') };
    getStatements.mockReturnValue(statements);
    registerSqliteIpc();
    handlers = new Map(ipcMain.handle.mock.calls);
  });

  it('registers one channel per exposed statement', () => {
    expect([...handlers.keys()]).toEqual([
      'datastore:file-index:file_index_size',
      'datastore:file-index:file_index_clear',
      'datastore:runner_responses:get_runner_response',
      'datastore:runner_responses:delete_runner_responses_for_collection',
      'datastore:recent_collections:list_recent_collections',
      'datastore:request_history:get_request_history',
      'datastore:request_history:delete_request_history'
    ]);
  });

  it('registers the request history handlers', () => {
    expect(handlers.get('datastore:request_history:get_request_history')).toBe(handleGetRequestHistory);
    expect(handlers.get('datastore:request_history:delete_request_history')).toBe(handleDeleteRequestHistory);
  });

  it('reads the file index size', () => {
    expect(invoke('datastore:file-index:file_index_size')).toBe('result');
    expect(statements.execute).toHaveBeenCalledWith('file_index_size');
  });

  it('clears the file index', () => {
    expect(invoke('datastore:file-index:file_index_clear')).toBe('result');
    expect(statements.execute).toHaveBeenCalledWith('file_index_clear');
  });

  it('looks the statements up on every call', () => {
    const replacement = { execute: jest.fn(() => 'replacement') };
    getStatements.mockReturnValue(replacement);

    expect(invoke('datastore:file-index:file_index_size')).toBe('replacement');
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
      readRunnerExchange.mockReset().mockResolvedValue('exchange');
    });

    it('returns the exchange rebuilt from the row and its files', async () => {
      expect(await invoke(channel, { request_uid: 'run-1', extra: 'ignored' })).toBe('exchange');
      expect(readRunnerExchange).toHaveBeenCalledWith('run-1', 10);
    });

    it('forwards the max preview size the renderer asks for', async () => {
      await invoke(channel, { request_uid: 'run-1', max_preview_size_mb: 3 });
      expect(readRunnerExchange).toHaveBeenCalledWith('run-1', 3);
    });

    it('caps the max preview size at 500 MB', async () => {
      await invoke(channel, { request_uid: 'run-1', max_preview_size_mb: 2048 });
      expect(readRunnerExchange).toHaveBeenCalledWith('run-1', 500);
    });

    it.each([undefined, null, '5', 'abc', 0, -1, NaN, Infinity])('uses the stored preference when the renderer sends %p', async (size) => {
      await invoke(channel, { request_uid: 'run-1', max_preview_size_mb: size });
      expect(readRunnerExchange).toHaveBeenCalledWith('run-1', 10);
    });

    it.each([undefined, {}, { request_uid: '' }, { request_uid: 42 }, { request_uid: { id: 'x' } }])(
      'rejects %p without touching the database',
      (params) => {
        expect(() => invoke(channel, params)).toThrow('request_uid must be a non-empty string');
        expect(readRunnerExchange).not.toHaveBeenCalled();
      }
    );
  });

  describe('delete_runner_responses_for_collection', () => {
    const channel = 'datastore:runner_responses:delete_runner_responses_for_collection';

    beforeEach(() => {
      clearRunnerResponses.mockReset().mockResolvedValue(undefined);
    });

    it('clears the rows and their files by collection uid only', async () => {
      await invoke(channel, { collection_uid: 'col-1', extra: 'ignored' });
      expect(clearRunnerResponses).toHaveBeenCalledWith('col-1');
    });

    it.each([undefined, {}, { collection_uid: '' }, { collection_uid: 42 }])(
      'rejects %p without touching the database',
      (params) => {
        expect(() => invoke(channel, params)).toThrow('collection_uid must be a non-empty string');
        expect(clearRunnerResponses).not.toHaveBeenCalled();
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
});

describe('request history IPC handlers', () => {
  const event = { sender: { id: 7 } };

  beforeEach(() => {
    getRequestHistory.mockClear();
    deleteRequestHistory.mockClear();
  });

  it('scopes reads and deletes to the sending window', () => {
    handleGetRequestHistory(event, { id: 'one', window_id: 8 });
    handleDeleteRequestHistory(event, { ids: ['one'], window_id: 8 });
    expect(getRequestHistory).toHaveBeenCalledWith(7, 'one');
    expect(deleteRequestHistory).toHaveBeenCalledWith(7, ['one']);
  });

  it('rejects a missing read ID without touching storage', () => {
    expect(() => handleGetRequestHistory(event, {})).toThrow('id must be a non-empty string');
    expect(getRequestHistory).not.toHaveBeenCalled();
  });

  it('rejects invalid delete IDs without touching storage', () => {
    expect(() => handleDeleteRequestHistory(event, { ids: ['one', 42] })).toThrow('id must be a non-empty string');
    expect(deleteRequestHistory).not.toHaveBeenCalled();
  });

  it('rejects delete batches larger than 100 IDs without touching storage', () => {
    expect(() => handleDeleteRequestHistory(event, { ids: Array(101).fill('one') })).toThrow('Expected at most 100 history IDs');
    expect(deleteRequestHistory).not.toHaveBeenCalled();
  });
});
