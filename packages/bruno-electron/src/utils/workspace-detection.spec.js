const crypto = require('node:crypto');
const fs = require('node:fs');
const fsExtra = require('fs-extra');
const os = require('node:os');
const path = require('node:path');
const AdmZip = require('adm-zip');
const { readWorkspaceCollections, isWorkspaceZip } = require('./workspace-detection');

const WORKSPACE_YML = 'opencollection: 1.0.0\ninfo:\n  name: Petstore\n  type: workspace\ncollections:\n';
const originalPlatform = Object.getOwnPropertyDescriptor(process, 'platform');

describe('workspace detection', () => {
  let tempDir;

  beforeEach(() => {
    tempDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'bruno-workspace-detection-')));
  });

  afterEach(() => {
    Object.defineProperty(process, 'platform', originalPlatform);
    fs.rmSync(tempDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });

  describe('readWorkspaceCollections', () => {
    const folderWithWorkspaceFile = (content) => {
      fs.writeFileSync(path.join(tempDir, 'workspace.yml'), content);
      return tempDir;
    };

    it('lists the collections of a folder with a Bruno workspace.yml', async () => {
      const ordersPath = path.join(tempDir, 'collections', 'orders');
      fs.mkdirSync(ordersPath, { recursive: true });
      fs.writeFileSync(path.join(ordersPath, 'opencollection.yml'), 'opencollection: 1.0.0\ninfo:\n  name: Orders\n');
      const folderPath = folderWithWorkspaceFile(`${WORKSPACE_YML}  - name: Orders\n    path: collections/orders\n  - name: Gone\n    path: collections/gone\n`);

      expect(await readWorkspaceCollections(folderPath)).toEqual({ collectionPaths: [ordersPath], missingCollectionCount: 1 });
    });

    it('gives a collection path that workspace.yml stores with forward slashes in its Windows form on Windows', async () => {
      Object.defineProperty(process, 'platform', { value: 'win32' });
      const authPath = path.join(tempDir, 'shared', 'auth');
      fs.mkdirSync(authPath, { recursive: true });
      fs.writeFileSync(path.join(authPath, 'opencollection.yml'), 'opencollection: 1.0.0\ninfo:\n  name: Auth\n');
      const folderPath = folderWithWorkspaceFile(`${WORKSPACE_YML}  - name: Auth\n    path: ${JSON.stringify(authPath.split(path.sep).join('/'))}\n`);

      expect(await readWorkspaceCollections(folderPath)).toEqual({ collectionPaths: [path.win32.normalize(authPath)], missingCollectionCount: 0 });
    });

    it('counts a network share that workspace.yml names outside the picked folder as missing on Windows, without touching it', async () => {
      Object.defineProperty(process, 'platform', { value: 'win32' });
      const ordersPath = path.join(tempDir, 'collections', 'orders');
      fs.mkdirSync(ordersPath, { recursive: true });
      fs.writeFileSync(path.join(ordersPath, 'opencollection.yml'), 'opencollection: 1.0.0\ninfo:\n  name: Orders\n');
      const folderPath = folderWithWorkspaceFile(`${WORKSPACE_YML}  - name: Orders\n    path: collections/orders\n  - name: Api\n    path: '\\\\some-host\\share\\api'\n  - name: Docs\n    path: //some-host/share/docs\n`);
      const checkedPaths = jest.spyOn(fsExtra, 'existsSync');

      const result = await readWorkspaceCollections(folderPath);
      const shareChecks = checkedPaths.mock.calls.filter(([checkedPath]) => String(checkedPath).includes('some-host'));
      checkedPaths.mockRestore();

      expect(result).toEqual({ collectionPaths: [path.win32.normalize(ordersPath)], missingCollectionCount: 2 });
      expect(shareChecks).toEqual([]);
    });

    it('treats a workspace whose collections cannot be listed as one without collections', async () => {
      const folderPath = folderWithWorkspaceFile('opencollection: 1.0.0\ninfo:\n  name: Petstore\n  type: workspace\ncollections:\n  orders: collections/orders\n');

      expect(await readWorkspaceCollections(folderPath)).toEqual({ collectionPaths: [], missingCollectionCount: 0 });
    });

    it.each([
      ['has no workspace.yml', null],
      ['has a workspace.yml of another tool', 'name: build\nsteps: []\n'],
      ['has a workspace.yml without a name', 'opencollection: 1.0.0\ninfo:\n  type: workspace\n'],
      ['has a workspace.yml that is not valid YAML', 'info: [Petstore\n'],
      ['has an empty workspace.yml', ''],
      ['has a valid workspace.yml over 1 MB', `${WORKSPACE_YML}#${'x'.repeat(1024 * 1024)}\n`]
    ])('does not treat a folder that %s as a workspace', async (_description, content) => {
      const folderPath = content === null ? tempDir : folderWithWorkspaceFile(content);

      expect(await readWorkspaceCollections(folderPath)).toBeNull();
    });
  });

  describe('isWorkspaceZip', () => {
    const writeZip = (entries) => {
      const zipPath = path.join(tempDir, 'export.zip');
      const zip = new AdmZip();
      Object.entries(entries).forEach(([entryName, content]) => zip.addFile(entryName, Buffer.from(content)));
      zip.writeZip(zipPath);
      return zipPath;
    };

    it.each([
      ['at its root', { 'workspace.yml': WORKSPACE_YML, 'collections/orders/opencollection.yml': '' }],
      ['in its only top folder', { 'Petstore/workspace.yml': WORKSPACE_YML, 'Petstore/collections/orders/opencollection.yml': '' }],
      ['in its only top folder next to git metadata', { '.git/HEAD': 'ref: refs/heads/main', 'Petstore/workspace.yml': WORKSPACE_YML }]
    ])('recognises a workspace export with workspace.yml %s', async (_description, entries) => {
      expect(await isWorkspaceZip(writeZip(entries))).toBe(true);
    });

    it.each([
      ['a collection export', { 'bruno.json': '{}', 'ping.bru': '' }],
      ['a workspace.yml deeper than its only top folder', { 'exports/Petstore/workspace.yml': WORKSPACE_YML }],
      ['a workspace.yml in one of several top folders', { 'Petstore/workspace.yml': WORKSPACE_YML, '__MACOSX/Petstore/._workspace.yml': '' }],
      ['a workspace.yml of another tool', { 'workspace.yml': 'name: build\nsteps: []\n' }],
      ['a valid workspace.yml over 1 MB', { 'workspace.yml': `${WORKSPACE_YML}#${'x'.repeat(1024 * 1024)}\n` }]
    ])('does not treat %s as a workspace export', async (_description, entries) => {
      expect(await isWorkspaceZip(writeZip(entries))).toBe(false);
    });

    it('does not read a zip over 20 MB, even a workspace export', async () => {
      const zipPath = writeZip({ 'workspace.yml': WORKSPACE_YML, 'collections/orders/data.bin': crypto.randomBytes(21 * 1024 * 1024) });

      expect(fs.statSync(zipPath).size).toBeGreaterThan(20 * 1024 * 1024);
      expect(await isWorkspaceZip(zipPath)).toBe(false);
    });

    it('says no for a file that is not a zip or does not exist', async () => {
      const notZip = path.join(tempDir, 'notes.zip');
      fs.writeFileSync(notZip, 'not a zip');

      expect(await isWorkspaceZip(notZip)).toBe(false);
      expect(await isWorkspaceZip(path.join(tempDir, 'missing.zip'))).toBe(false);
    });
  });
});
