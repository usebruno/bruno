const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// Jest cannot load this ESM package. Mirror its binPathFor so spawn targets the same binary.
jest.mock('@vscode/ripgrep-universal', () => {
  const path = require('node:path');
  return {
    binPathFor: ({ os, arch }) => path.join(
      path.resolve(__dirname, '../../../../../node_modules/@vscode/ripgrep-universal'),
      'bin',
      `${os}-${arch}`,
      os === 'win32' ? 'rg.exe' : 'rg'
    )
  };
});

const writeRequest = (root, relativePath, name) => {
  const filePath = path.join(root, relativePath);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `meta {\n  name: ${name}\n}\n`);
};

const writeFolder = (root, folderRelativePath, name) => {
  const dir = path.join(root, folderRelativePath);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'folder.bru'), `meta {\n  name: ${name}\n}\n`);
};

describe('ripgrep process', () => {
  let root;
  let messages;
  let send;

  beforeEach(() => {
    jest.resetModules();
    messages = [];
    process.parentPort = {
      postMessage: (message) => messages.push(message),
      on: (event, handler) => {
        send = (data) => handler({ data });
      }
    };
    require('./ripgrep-process');
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'bruno-rg-'));
  });

  afterEach(() => {
    delete process.parentPort;
    if (root) fs.rmSync(root, { recursive: true, force: true });
  });

  const search = async (data) => {
    send({ type: 'search', id: 1, roots: [root], query: 'hit', ...data });
    const start = Date.now();
    while (!messages.some((message) => message.type === 'done')) {
      if (Date.now() - start > 5000) throw new Error('ripgrep search did not finish');
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    return messages.filter((message) => message.type === 'batch').flatMap((message) => message.paths).sort();
  };

  it('skips folders listed in the collection ignore config', async () => {
    writeRequest(root, 'hit.bru', 'hit');
    writeRequest(root, path.join('ignored', 'hit.bru'), 'hit');
    writeRequest(root, path.join('nested', 'skip', 'hit.bru'), 'hit');

    const paths = await search({ ignore: { [root]: ['ignored', '**/skip/**'] } });

    expect(paths).toEqual(['hit.bru']);
  });

  it('skips requests in the collection-root mocks folder', async () => {
    writeRequest(root, 'hit.bru', 'hit');
    writeRequest(root, path.join('mocks', 'hit.bru'), 'hit');
    writeRequest(root, path.join('nested', 'mocks', 'hit.bru'), 'hit');

    const paths = await search({});

    expect(paths).toEqual(['hit.bru', path.join('nested', 'mocks', 'hit.bru')].sort());
  });

  it('searches every folder when the collection has no ignore config', async () => {
    writeRequest(root, 'hit.bru', 'hit');
    writeRequest(root, path.join('ignored', 'hit.bru'), 'hit');

    const paths = await search({});

    expect(paths).toEqual(['hit.bru', path.join('ignored', 'hit.bru')].sort());
  });

  it('includes folder.bru files whose name matches', async () => {
    writeFolder(root, 'accounts', 'hit accounts');
    writeFolder(root, 'other', 'miss');
    writeRequest(root, path.join('accounts', 'charge.bru'), 'charge');

    const paths = await search({});

    expect(paths).toEqual([path.join('accounts', 'folder.bru')]);
  });
  it('lists a request without a name by its file name', async () => {
    fs.writeFileSync(path.join(root, 'hit-unnamed.bru'), 'meta {\n  type: http\n}\n\nget {\n  url: https://example.com\n}\n');
    fs.writeFileSync(path.join(root, 'other-unnamed.bru'), 'meta {\n  type: http\n}\n');
    writeRequest(root, 'named.bru', 'named');

    const paths = await search({});

    expect(paths).toEqual(['hit-unnamed.bru']);
  });

  it('lists a folder without a name by its directory name', async () => {
    fs.mkdirSync(path.join(root, 'hit-folder'), { recursive: true });
    fs.writeFileSync(path.join(root, 'hit-folder', 'folder.bru'), 'meta {\n  seq: 1\n}\n');

    const paths = await search({});

    expect(paths).toEqual([path.join('hit-folder', 'folder.bru')]);
  });

  it('reports a file only once when both its content and its fallback name match', async () => {
    fs.writeFileSync(path.join(root, 'hit-unnamed.bru'), 'meta {\n  type: http\n}\n\nget {\n  url: https://hit.example.com\n}\n');

    const paths = await search({});

    expect(paths).toEqual(['hit-unnamed.bru']);
  });

  describe('narrowing a longer query', () => {
    it('reuses a recent result, then searches the disk again once it is too old', async () => {
      const now = jest.spyOn(Date, 'now').mockReturnValue(1000);
      writeRequest(root, 'hit-one.bru', 'hit-one');
      await search({ id: 1, query: 'hit' });

      writeRequest(root, 'hit-two.bru', 'hit-two');
      messages.length = 0;
      now.mockReturnValue(1500);
      expect(await search({ id: 2, query: 'hit-t' })).toEqual([]);

      messages.length = 0;
      now.mockReturnValue(1000 + 2001);
      expect(await search({ id: 3, query: 'hit-tw' })).toEqual(['hit-two.bru']);
      now.mockRestore();
    });
  });
});
