const crypto = require('node:crypto');
const fs = require('node:fs');
const fsPromises = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const AdmZip = require('adm-zip');
const { isWorkspaceFolder, isWorkspaceZip } = require('./workspace-detection');

const WORKSPACE_YML = 'opencollection: 1.0.0\ninfo:\n  name: Petstore\n  type: workspace\ncollections:\n';

describe('workspace detection', () => {
  let tempDir;

  beforeEach(() => {
    tempDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'bruno-workspace-detection-')));
  });

  afterEach(() => {
    jest.restoreAllMocks();
    fs.rmSync(tempDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });

  describe('isWorkspaceFolder', () => {
    const folderWithWorkspaceFile = (content) => {
      fs.writeFileSync(path.join(tempDir, 'workspace.yml'), content);
      return tempDir;
    };

    it.each([
      ['names collections', `${WORKSPACE_YML}  - name: Orders\n    path: collections/orders\n`],
      ['names no collections', `${WORKSPACE_YML.trimEnd()} []\n`],
      ['lists its collections in a shape Bruno cannot read', `${WORKSPACE_YML}  orders: collections/orders\n`]
    ])('treats a folder with a Bruno workspace.yml that %s as a workspace', async (_description, content) => {
      expect(await isWorkspaceFolder(folderWithWorkspaceFile(content))).toBe(true);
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

      expect(await isWorkspaceFolder(folderPath)).toBe(false);
    });

    it('reads at most 1 MB of a workspace.yml whatever size it reports', async () => {
      const folderPath = folderWithWorkspaceFile(`${WORKSPACE_YML}#${'x'.repeat(1024 * 1024)}\n`);
      jest.spyOn(fsPromises, 'stat').mockResolvedValue({ isFile: () => true, size: 0 });

      expect(await isWorkspaceFolder(folderPath)).toBe(false);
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
