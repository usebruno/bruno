jest.mock('electron', () => ({
  ipcMain: { handle: jest.fn() }
}));
jest.mock('../app/recent-collections', () => ({ removeDeletedAndListRecentCollections: jest.fn() }));

const { ipcMain } = require('electron');
const { removeDeletedAndListRecentCollections } = require('../app/recent-collections');
const { registerRecentCollectionsIpc } = require('./recent-collections');

const CHANNEL = 'renderer:recent-collections:remove-deleted-and-list';

describe('recent collections IPC', () => {
  let handlers;

  const invoke = (...args) => handlers.get(CHANNEL)({}, ...args);

  beforeEach(() => {
    jest.clearAllMocks();
    registerRecentCollectionsIpc();
    handlers = new Map(ipcMain.handle.mock.calls);
  });

  it('registers only the remove-deleted-and-list channel', () => {
    expect([...handlers.keys()]).toEqual([CHANNEL]);
  });

  it('returns the rows left once deleted collections are removed, ignoring what the window sends', async () => {
    const rows = [
      { path: '/projects/orders', name: 'Orders API', openedAt: 2, removedAt: null },
      { path: '/projects/users', name: 'Users API', openedAt: 1, removedAt: null }
    ];
    removeDeletedAndListRecentCollections.mockResolvedValue(rows);

    await expect(invoke({ max_rows: 1000 })).resolves.toBe(rows);
    expect(removeDeletedAndListRecentCollections).toHaveBeenCalledWith();
  });

  it('surfaces the error when the rows cannot be read', async () => {
    removeDeletedAndListRecentCollections.mockRejectedValue(
      new Error('The database is unavailable, cannot run statement "list_recent_collections"')
    );

    await expect(invoke()).rejects.toThrow('The database is unavailable');
  });
});
