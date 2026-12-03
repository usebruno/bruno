const fs = require('fs');
const os = require('os');
const path = require('path');

jest.mock('electron', () => ({
  ipcMain: { handle: jest.fn() },
  BrowserWindow: { getAllWindows: () => [] }
}));

const { prepareMockServerWrite } = require('../../src/ipc/mock-server');
const { getMockServerUid, invalidateMockServerFile } = require('@usebruno/mock-server');
const { ensureWorkspaceGitignoreEntry } = require('../../src/utils/workspace-config');

const V1_CONTENT = 'info:\n  name: Legacy\nmock:\n  port: 4030\nroutes: []\n';
const V2_CONTENT = 'mockserver: "2.0.0"\ninfo:\n  name: Current\n  type: mock\nconfig:\n  port: 4031\n';

describe('mock server legacy writes', () => {
  let workspacePath;
  let gitignorePath;

  const seedMockFile = (filename, content) => {
    const pathname = path.join(workspacePath, 'mocks', filename);
    fs.mkdirSync(path.dirname(pathname), { recursive: true });
    fs.writeFileSync(pathname, content, 'utf8');
    invalidateMockServerFile(pathname);
    return { workspacePath, mockServerUid: getMockServerUid(pathname) };
  };

  beforeEach(() => {
    workspacePath = fs.mkdtempSync(path.join(os.tmpdir(), 'bruno-mock-legacy-ipc-'));
    gitignorePath = path.join(workspacePath, '.gitignore');
  });

  afterEach(() => {
    fs.rmSync(workspacePath, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  });

  describe('prepareMockServerWrite', () => {
    it('ignores mock backups in git before a v1 file is first written', async () => {
      await prepareMockServerWrite(seedMockFile('legacy.yml', V1_CONTENT));

      expect(fs.readFileSync(gitignorePath, 'utf8')).toBe('mocks/.backup/\n');
    });

    it('leaves .gitignore alone for v2 files and for new servers', async () => {
      await prepareMockServerWrite(seedMockFile('current.yml', V2_CONTENT));
      await prepareMockServerWrite({ workspacePath, mockServerUid: 'not-created-yet' });

      expect(fs.existsSync(gitignorePath)).toBe(false);
    });

    it('fails when .gitignore cannot be written, so the caller never writes the v1 file', async () => {
      const location = seedMockFile('legacy.yml', V1_CONTENT);
      fs.mkdirSync(gitignorePath);

      await expect(prepareMockServerWrite(location)).rejects.toThrow();
      expect(fs.readFileSync(path.join(workspacePath, 'mocks', 'legacy.yml'), 'utf8')).toBe(V1_CONTENT);
    });
  });

  describe('ensureWorkspaceGitignoreEntry', () => {
    it('appends the entry once and keeps existing lines', async () => {
      fs.writeFileSync(gitignorePath, 'node_modules\n.env', 'utf8');

      await ensureWorkspaceGitignoreEntry(workspacePath, 'mocks/.backup/');
      await ensureWorkspaceGitignoreEntry(workspacePath, 'mocks/.backup/');

      expect(fs.readFileSync(gitignorePath, 'utf8')).toBe('node_modules\n.env\nmocks/.backup/\n');
    });

    it('does not count a pattern with a leading space as the same entry', async () => {
      fs.writeFileSync(gitignorePath, ' mocks/.backup/\nmocks/other  \n', 'utf8');

      await ensureWorkspaceGitignoreEntry(workspacePath, 'mocks/.backup/');
      await ensureWorkspaceGitignoreEntry(workspacePath, 'mocks/other');

      expect(fs.readFileSync(gitignorePath, 'utf8')).toBe(' mocks/.backup/\nmocks/other  \nmocks/.backup/\n');
    });

    it('recognizes an existing entry in a CRLF file', async () => {
      fs.writeFileSync(gitignorePath, 'node_modules\r\nmocks/.backup/\r\n', 'utf8');

      await ensureWorkspaceGitignoreEntry(workspacePath, 'mocks/.backup/');

      expect(fs.readFileSync(gitignorePath, 'utf8')).toBe('node_modules\r\nmocks/.backup/\r\n');
    });
  });
});
