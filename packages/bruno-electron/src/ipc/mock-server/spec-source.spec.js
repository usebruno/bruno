const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');

jest.mock('electron', () => ({
  dialog: { showOpenDialog: jest.fn() },
  ipcMain: { on: jest.fn(), emit: jest.fn(), handle: jest.fn() }
}));

const { dialog } = require('electron');
const { assertSpecSourceLinkable, browseMockServerSpec, readMockServerSpec } = require('./spec-source');

const SPEC_YAML = [
  'openapi: 3.0.0',
  'info:',
  '  title: Orders',
  '  version: 1.0.0',
  'paths:',
  '  /orders/{orderId}:',
  '    get:',
  '      responses:',
  '        "200":',
  '          description: OK',
  ''
].join('\n');

const LINKED_SERVER_NAME = 'Linked Orders';

const writeWorkspace = (workspacePath, specPaths = []) => {
  fs.writeFileSync(path.join(workspacePath, 'workspace.yml'), [
    'opencollection: 1.0.0',
    'info:',
    '  name: Specs',
    '  type: workspace',
    'collections:',
    specPaths.length ? 'specs:' : 'specs: []',
    ...specPaths.map((specPath) => `  - name: spec\n    path: ${JSON.stringify(specPath)}`),
    ''
  ].join('\n'));
};

const writeLinkedMockServer = (workspacePath, specPath) => {
  fs.mkdirSync(path.join(workspacePath, 'mocks'), { recursive: true });
  fs.writeFileSync(path.join(workspacePath, 'mocks', 'linked-orders.yml'), [
    'info:',
    `  name: ${LINKED_SERVER_NAME}`,
    'mock:',
    '  port: 4599',
    '  source:',
    '    type: spec',
    `    path: ${JSON.stringify(specPath)}`,
    'routes: []',
    ''
  ].join('\n'));
};

const linkedServerUid = (workspacePath) => {
  const { listMockServers } = require('@usebruno/mock-server');
  return listMockServers(workspacePath).find((server) => server.name === LINKED_SERVER_NAME).uid;
};

describe('mock server spec source', () => {
  let tmpDir;
  let workspacePath;
  let specDir;

  const writeSpec = (filename) => {
    const specPath = path.join(specDir, filename);
    fs.writeFileSync(specPath, SPEC_YAML);
    return specPath;
  };

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bruno-mock-spec-source-'));
    workspacePath = path.join(tmpDir, 'workspace');
    specDir = path.join(tmpDir, 'specs');
    fs.mkdirSync(workspacePath);
    fs.mkdirSync(specDir);
    writeWorkspace(workspacePath);
    dialog.showOpenDialog.mockReset();
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });

  it('reads a file picked in the dialog without adding it to the workspace', async () => {
    const specPath = writeSpec('browsed.yaml');
    dialog.showOpenDialog.mockResolvedValue({ canceled: false, filePaths: [specPath] });

    await expect(browseMockServerSpec(null)).resolves.toBe(path.resolve(specPath));

    expect(readMockServerSpec({ workspacePath }, specPath).info.title).toBe('Orders');
    expect(fs.readFileSync(path.join(workspacePath, 'workspace.yml'), 'utf8')).not.toContain('browsed.yaml');
  });

  it('returns null when the dialog is cancelled', async () => {
    dialog.showOpenDialog.mockResolvedValue({ canceled: true, filePaths: [] });

    await expect(browseMockServerSpec(null)).resolves.toBeNull();
  });

  it('rejects a picked file that is not yaml or json', async () => {
    dialog.showOpenDialog.mockResolvedValue({ canceled: false, filePaths: [path.join(specDir, 'notes.txt')] });

    await expect(browseMockServerSpec(null)).rejects.toThrow('Invalid file format');
  });

  it('reads a spec registered in the workspace', () => {
    const specPath = writeSpec('registered.yaml');
    writeWorkspace(workspacePath, [specPath]);

    expect(readMockServerSpec({ workspacePath }, specPath).info.title).toBe('Orders');
  });

  it('reads the spec a mock server already links to, in a later session', () => {
    const specPath = writeSpec('linked.yaml');
    writeLinkedMockServer(workspacePath, specPath);

    const location = { workspacePath, mockServerUid: linkedServerUid(workspacePath) };
    expect(readMockServerSpec(location, specPath).info.title).toBe('Orders');
  });

  it('names the path when the linked spec file no longer exists', () => {
    const specPath = path.join(specDir, 'deleted.yaml');
    writeLinkedMockServer(workspacePath, specPath);

    const location = { workspacePath, mockServerUid: linkedServerUid(workspacePath) };
    expect(() => readMockServerSpec(location, specPath)).toThrow(
      `File does not exist at "${specPath}". Please check the selected file and retry.`
    );
  });

  it('refuses a path the user never chose for this mock server', () => {
    const specPath = writeSpec('unrelated.yaml');
    const otherSpecPath = writeSpec('other.yaml');
    writeLinkedMockServer(workspacePath, otherSpecPath);

    const location = { workspacePath, mockServerUid: linkedServerUid(workspacePath) };
    expect(() => readMockServerSpec(location, specPath)).toThrow('This API spec is not linked to the mock server.');
    expect(() => readMockServerSpec({ workspacePath }, path.join(specDir, 'missing.yaml'))).toThrow('not linked');
  });

  describe('linking a spec to a saved mock server', () => {
    const specInstance = (specPath) => ({ name: 'Orders', sourceType: 'spec', specPath });

    it('allows a file picked in the dialog, a workspace spec, or a spec another mock server links to', async () => {
      const browsedPath = writeSpec('browsed.yaml');
      dialog.showOpenDialog.mockResolvedValue({ canceled: false, filePaths: [browsedPath] });
      await browseMockServerSpec(null);

      const registeredPath = writeSpec('registered.yaml');
      writeWorkspace(workspacePath, [registeredPath]);

      const linkedPath = writeSpec('linked.yaml');
      writeLinkedMockServer(workspacePath, linkedPath);

      for (const specPath of [browsedPath, registeredPath, linkedPath]) {
        expect(() => assertSpecSourceLinkable(workspacePath, specInstance(specPath))).not.toThrow();
      }
    });

    it('refuses a path the user never chose, so saving cannot grant a read', () => {
      const unrelatedPath = writeSpec('unrelated.yaml');

      expect(() => assertSpecSourceLinkable(workspacePath, specInstance(unrelatedPath))).toThrow(
        'This API spec was not selected for the mock server.'
      );
    });

    it('ignores mock servers that are not backed by a spec', () => {
      expect(() => assertSpecSourceLinkable(workspacePath, { name: 'Manual', sourceType: 'manual' })).not.toThrow();
    });
  });
});
