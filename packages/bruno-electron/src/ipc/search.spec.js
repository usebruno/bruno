const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const mockService = {
  search: jest.fn(() => 1),
  resolveWindow: jest.fn(() => ({ items: [] })),
  cancel: jest.fn(),
  shutdown: jest.fn()
};
const handlers = {};

jest.mock('electron', () => ({
  ipcMain: { handle: (channel, handler) => { handlers[channel] = handler; } },
  BrowserWindow: { fromWebContents: jest.fn(() => null) }
}));
jest.mock('../services/search', () => ({ SearchService: jest.fn(() => mockService) }));
jest.mock('../services/search-index', () => ({ getSearchIndex: jest.fn() }));

const { registerSearchIpc } = require('./search');

describe('search ipc', () => {
  let root;

  beforeAll(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'search-ipc-'));
    fs.writeFileSync(path.join(root, 'bruno.json'), '{}');
    registerSearchIpc();
  });

  afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

  afterEach(() => jest.clearAllMocks());

  const searchCollections = (args) => handlers['renderer:search-collections']({ sender: {} }, args);
  const searchWindow = (args) => handlers['renderer:search-window']({}, args);

  describe('renderer:search-collections', () => {
    it('starts a search over collection folders', () => {
      searchCollections({ roots: [root], query: 'hit', id: 2 });
      expect(mockService.search).toHaveBeenCalledWith(expect.objectContaining({ roots: [root], query: 'hit', id: 2 }), expect.any(Function));
    });

    it('rejects a non-string query', () => {
      expect(() => searchCollections({ roots: [root], query: 5 })).toThrow('query must be a string');
    });

    it('rejects relative roots', () => {
      expect(() => searchCollections({ roots: ['relative/path'], query: 'a' })).toThrow('absolute');
    });

    it('rejects folders that are not Bruno collections', () => {
      expect(() => searchCollections({ roots: [os.tmpdir()], query: 'a' })).toThrow('Bruno collection folders');
    });

    it.each([0, -1, 1.5, '3'])('rejects the search id %p', (id) => {
      expect(() => searchCollections({ roots: [root], query: 'a', id })).toThrow('positive integer');
    });
  });

  describe('renderer:search-window', () => {
    it('resolves a window of request files', () => {
      searchWindow({ id: 1, collectionPath: root, relativePaths: ['a.bru', 'folder/b.yml'] });
      expect(mockService.resolveWindow).toHaveBeenCalledWith({ id: 1, collectionPath: path.resolve(root), relativePaths: ['a.bru', 'folder/b.yml'] });
    });

    it('rejects a relative collection path', () => {
      expect(() => searchWindow({ id: 1, collectionPath: 'rel', relativePaths: [] })).toThrow('absolute');
    });

    it('rejects a non-integer id', () => {
      expect(() => searchWindow({ id: 'x', collectionPath: root, relativePaths: [] })).toThrow('integer');
    });

    it.each([
      ['an absolute path', '/etc/passwd.bru'],
      ['a parent traversal', '../outside.bru'],
      ['a nested parent traversal', 'folder/../../outside.bru'],
      ['a file that is not a request or folder', 'notes.txt']
    ])('rejects %s', (_, relativePath) => {
      expect(() => searchWindow({ id: 1, collectionPath: root, relativePaths: [relativePath] })).toThrow('request or folder files');
    });
  });
});
