const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const yaml = require('js-yaml');
const { isCollectionInAnyWorkspace, getWorkspaceCollections } = require('./workspace-config');

const testOnWindows = process.platform === 'win32' ? test : test.skip;

describe('isCollectionInAnyWorkspace', () => {
  let rootPath;

  const makeWorkspace = (name, collections) => {
    const workspacePath = path.join(rootPath, name);
    fs.mkdirSync(workspacePath, { recursive: true });
    fs.writeFileSync(path.join(workspacePath, 'workspace.yml'), yaml.dump({ collections }));
    return workspacePath;
  };

  beforeEach(() => {
    rootPath = fs.mkdtempSync(path.join(os.tmpdir(), 'bruno-workspace-config-'));
  });

  afterEach(() => {
    fs.rmSync(rootPath, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  });

  test('finds a collection listed by a path relative to the workspace', () => {
    const workspacePath = makeWorkspace('one', [{ name: 'API', path: 'collections/api' }]);

    expect(isCollectionInAnyWorkspace([workspacePath], path.join(workspacePath, 'collections', 'api'))).toBe(true);
  });

  test('finds a collection listed by an absolute path in any of the workspaces', () => {
    const collectionPath = path.join(rootPath, 'external', 'api');
    const empty = makeWorkspace('empty', []);
    const listing = makeWorkspace('listing', [{ name: 'API', path: collectionPath }]);

    expect(isCollectionInAnyWorkspace([empty, listing], collectionPath)).toBe(true);
  });

  test('returns false when no workspace lists the collection', () => {
    const workspacePath = makeWorkspace('one', [{ name: 'Other', path: 'collections/other' }]);

    expect(isCollectionInAnyWorkspace([workspacePath], path.join(workspacePath, 'collections', 'api'))).toBe(false);
  });

  testOnWindows('matches a collection path that differs only in letter case', () => {
    const collectionPath = path.join(rootPath, 'External', 'API');
    const workspacePath = makeWorkspace('one', [{ name: 'API', path: collectionPath }]);

    expect(isCollectionInAnyWorkspace([workspacePath], collectionPath.toLowerCase())).toBe(true);
  });

  test('assumes the collection is still listed when a workspace.yml cannot be read', () => {
    const workspacePath = makeWorkspace('broken', []);
    fs.writeFileSync(path.join(workspacePath, 'workspace.yml'), '');

    expect(isCollectionInAnyWorkspace([workspacePath], path.join(rootPath, 'api'))).toBe(true);
  });
});

describe('getWorkspaceCollections', () => {
  let rootPath;

  beforeEach(() => {
    rootPath = fs.mkdtempSync(path.join(os.tmpdir(), 'bruno-workspace-config-'));
  });

  afterEach(() => {
    fs.rmSync(rootPath, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  });

  testOnWindows('returns native separators for an absolute path stored with forward slashes', () => {
    const collectionPath = path.join(rootPath, 'external', 'api');
    fs.mkdirSync(collectionPath, { recursive: true });
    fs.writeFileSync(path.join(collectionPath, 'bruno.json'), JSON.stringify({ version: '1', name: 'API', type: 'collection' }));
    const workspacePath = path.join(rootPath, 'workspace');
    fs.mkdirSync(workspacePath);
    fs.writeFileSync(
      path.join(workspacePath, 'workspace.yml'),
      yaml.dump({ collections: [{ name: 'API', path: collectionPath.replace(/\\/g, '/') }] })
    );

    expect(getWorkspaceCollections(workspacePath).map((collection) => collection.path)).toEqual([collectionPath]);
  });
});
