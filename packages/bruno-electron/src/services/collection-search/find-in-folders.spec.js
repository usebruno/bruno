const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

jest.mock('./mount-points', () => ({ getSkippedMountPoints: jest.fn() }));

const { getSkippedMountPoints } = require('./mount-points');
const { findCollectionsInFolders } = require('./find-in-folders');

const folderLinkType = process.platform === 'win32' ? 'junction' : 'dir';
const canRemoveReadAccess = process.platform !== 'win32' && process.getuid() !== 0;
const canMakePipes = process.platform !== 'win32';

describe('findCollectionsInFolders', () => {
  let tempDir;

  beforeEach(() => {
    tempDir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'bruno-collection-search-')));
    getSkippedMountPoints.mockResolvedValue(new Set());
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });

  const makeFolder = (...segments) => {
    const folderPath = path.join(tempDir, ...segments);
    fs.mkdirSync(folderPath, { recursive: true });
    return folderPath;
  };

  const makeBruCollection = (name, ...segments) => {
    const folderPath = makeFolder(...segments);
    fs.writeFileSync(path.join(folderPath, 'bruno.json'), JSON.stringify({ version: '1', name, type: 'collection' }));
    return folderPath;
  };

  const makeYmlCollection = (name, ...segments) => {
    const folderPath = makeFolder(...segments);
    fs.writeFileSync(path.join(folderPath, 'opencollection.yml'), `opencollection: 1.0.0\ninfo:\n  name: ${name}\n`);
    return folderPath;
  };

  const makeBrokenCollection = (...segments) => {
    const folderPath = makeFolder(...segments);
    fs.writeFileSync(path.join(folderPath, 'bruno.json'), '{ not json');
    return folderPath;
  };

  const folderSummary = (folderPath, status, collectionPaths = [], importableFiles = []) => ({
    path: folderPath,
    status,
    collectionPaths,
    importableFiles,
    isInSearchLocations: false
  });

  const makeWorkspace = (collectionEntries, ...segments) => {
    const folderPath = makeFolder(...segments);
    const collections = collectionEntries.map(({ name, path: collectionPath, remote }) =>
      `  - name: ${name}\n    path: ${JSON.stringify(collectionPath)}${remote ? `\n    remote: ${remote}` : ''}`);
    fs.writeFileSync(
      path.join(folderPath, 'workspace.yml'),
      `opencollection: 1.0.0\ninfo:\n  name: Petstore\n  type: workspace\ncollections:${collections.length > 0 ? `\n${collections.join('\n')}` : ' []'}\n`
    );
    return folderPath;
  };

  it('reports a picked collection with the name from its config', async () => {
    const bru = makeBruCollection('Payments', 'payments');
    const yml = makeYmlCollection('Orders', 'orders');

    const result = await findCollectionsInFolders([bru, yml]);

    expect(result.folders).toEqual([
      folderSummary(bru, 'collection', [bru]),
      folderSummary(yml, 'collection', [yml])
    ]);
    expect(result.collections).toEqual([
      { path: bru, name: 'Payments' },
      { path: yml, name: 'Orders' }
    ]);
    expect(result.stoppedEarly).toBe(false);
  });

  it('reports a plain folder with the collections inside it', async () => {
    const workspace = makeFolder('workspace');
    const first = makeBruCollection('First', 'workspace', 'collections', 'first');
    const second = makeYmlCollection('Second', 'workspace', 'second');
    makeBruCollection('Nested', 'workspace', 'second', 'nested');

    const result = await findCollectionsInFolders([workspace]);

    expect(result.folders).toEqual([folderSummary(workspace, 'folder', expect.arrayContaining([first, second]))]);
    expect(result.folders[0].collectionPaths).toHaveLength(2);
    expect(result.collections).toHaveLength(2);
  });

  it('leaves out collections in hidden, dependency and build folders', async () => {
    const workspace = makeFolder('workspace');
    makeBruCollection('Fixture', 'workspace', 'node_modules', 'package', 'fixture');
    makeBruCollection('Hidden', 'workspace', '.cache', 'hidden');
    makeBruCollection('Built', 'workspace', 'dist', 'built');
    const kept = makeBruCollection('Kept', 'workspace', 'kept');

    const result = await findCollectionsInFolders([workspace]);

    expect(result.collections).toEqual([{ path: kept, name: 'Kept' }]);
  });

  it('lists a collection that a link in the picked folder points to, and counts it for that folder', async () => {
    const outside = makeBruCollection('Payments', 'code', 'payments');
    const picked = makeFolder('api-collections');
    fs.symlinkSync(outside, path.join(picked, 'payments'), folderLinkType);

    const result = await findCollectionsInFolders([picked]);

    expect(result.folders).toEqual([folderSummary(picked, 'folder', [outside])]);
    expect(result.collections).toEqual([{ path: outside, name: 'Payments' }]);
  });

  it('counts a linked collection for both the folder with the link and the folder that holds it', async () => {
    const holder = makeFolder('holder');
    const collection = makeBruCollection('Payments', 'holder', 'payments');
    const linker = makeFolder('linker');
    fs.symlinkSync(collection, path.join(linker, 'payments'), folderLinkType);

    const result = await findCollectionsInFolders([linker, holder]);

    expect(result.folders).toEqual([folderSummary(linker, 'folder', [collection]), folderSummary(holder, 'folder', [collection])]);
    expect(result.collections).toEqual([{ path: collection, name: 'Payments' }]);
  });

  it('skips mounted network and removable drives inside the picked folder', async () => {
    const volumes = makeFolder('volumes');
    const share = makeFolder('volumes', 'share');
    makeBruCollection('Remote', 'volumes', 'share', 'remote');
    const local = makeBruCollection('Local', 'volumes', 'local');
    getSkippedMountPoints.mockResolvedValue(new Set([share]));

    const result = await findCollectionsInFolders([volumes]);

    expect(result.collections).toEqual([{ path: local, name: 'Local' }]);
  });

  it('skips collections whose config cannot be opened and reports them', async () => {
    const workspace = makeFolder('workspace');
    const broken = makeBrokenCollection('workspace', 'broken');
    const valid = makeBruCollection('Valid', 'workspace', 'valid');

    const result = await findCollectionsInFolders([workspace, broken]);

    expect(result.folders).toEqual([
      folderSummary(workspace, 'folder', [valid]),
      folderSummary(broken, 'broken-collection')
    ]);
    expect(result.collections).toEqual([{ path: valid, name: 'Valid' }]);
    expect(result.brokenCollectionPaths).toEqual([broken]);
  });

  it('reports a picked collection whose config has no name as one that cannot be opened', async () => {
    const folderPath = makeFolder('nameless');
    fs.writeFileSync(path.join(folderPath, 'bruno.json'), JSON.stringify({ version: '1', type: 'collection' }));

    const result = await findCollectionsInFolders([folderPath]);

    expect(result.folders).toEqual([folderSummary(folderPath, 'broken-collection')]);
    expect(result.collections).toEqual([]);
    expect(result.brokenCollectionPaths).toEqual([folderPath]);
  });

  (canMakePipes ? it : it.skip)('does not wait on a named pipe or a link to one in place of a config file', async () => {
    const pipeFolder = makeFolder('pipe');
    execFileSync('mkfifo', [path.join(pipeFolder, 'bruno.json')]);
    const linkFolder = makeFolder('link');
    fs.symlinkSync(path.join(pipeFolder, 'bruno.json'), path.join(linkFolder, 'bruno.json'));

    const result = await findCollectionsInFolders([pipeFolder, linkFolder]);

    expect(result.folders).toEqual([folderSummary(pipeFolder, 'folder'), folderSummary(linkFolder, 'broken-collection')]);
    expect(result.brokenCollectionPaths).toEqual([linkFolder]);
  });

  it('does not look for importable files in a folder whose only collection cannot be opened', async () => {
    const folderPath = makeFolder('exports');
    makeBrokenCollection('exports', 'broken');
    fs.writeFileSync(path.join(folderPath, 'Orders.postman_collection.json'), '{}');

    const result = await findCollectionsInFolders([folderPath]);

    expect(result.folders).toEqual([folderSummary(folderPath, 'folder')]);
  });

  it('reports the importable files of a folder without collections', async () => {
    const exports = makeFolder('exports');
    fs.writeFileSync(path.join(exports, 'Orders.postman_collection.json'), '{}');
    fs.writeFileSync(path.join(exports, 'readme.md'), '# Orders');

    const result = await findCollectionsInFolders([exports]);

    expect(result.folders).toEqual([
      folderSummary(exports, 'folder', [], [
        { path: path.join(exports, 'Orders.postman_collection.json'), name: 'Orders.postman_collection.json', format: 'postman' }
      ])
    ]);
  });

  describe('a picked Bruno workspace', () => {
    it('lists the collections inside its folder like any folder, whatever its workspace.yml names', async () => {
      const outside = makeYmlCollection('Auth', 'shared', 'auth');
      const workspace = makeWorkspace([
        { name: 'Orders', path: 'collections/orders' },
        { name: 'Auth', path: outside },
        { name: 'Gone', path: 'collections/gone' },
        { name: 'Remote', path: 'collections/remote', remote: 'https://example.com/remote.git' }
      ], 'petstore');
      const orders = makeYmlCollection('Orders', 'petstore', 'collections', 'orders');
      const billingCopy = makeYmlCollection('Billing copy', 'petstore', 'old', 'billing-copy');

      const result = await findCollectionsInFolders([workspace]);

      expect(result.folders).toEqual([folderSummary(workspace, 'workspace', expect.arrayContaining([orders, billingCopy]))]);
      expect(result.folders[0].collectionPaths).toHaveLength(2);
      expect(result.collections).toEqual(expect.arrayContaining([{ path: orders, name: 'Orders' }, { path: billingCopy, name: 'Billing copy' }]));
      expect(result.collections).toHaveLength(2);
    });

    it('reports a collection inside it whose config cannot be read as one that cannot be opened', async () => {
      const workspace = makeWorkspace([{ name: 'Broken', path: 'collections/broken' }], 'petstore');
      const broken = makeBrokenCollection('petstore', 'collections', 'broken');

      const result = await findCollectionsInFolders([workspace]);

      expect(result.folders).toEqual([folderSummary(workspace, 'workspace')]);
      expect(result.brokenCollectionPaths).toEqual([broken]);
    });

    it('does not look for importable files in a workspace', async () => {
      const workspace = makeWorkspace([], 'petstore');
      fs.writeFileSync(path.join(workspace, 'openapi.yaml'), 'openapi: 3.0.0\n');

      const result = await findCollectionsInFolders([workspace]);

      expect(result.folders).toEqual([folderSummary(workspace, 'workspace')]);
    });

    it('reports a workspace that is a collection too as a workspace that holds that collection', async () => {
      const workspace = makeWorkspace([], 'petstore');
      makeBruCollection('Petstore', 'petstore');

      const result = await findCollectionsInFolders([workspace]);

      expect(result.folders).toEqual([folderSummary(workspace, 'workspace', [workspace])]);
      expect(result.collections).toEqual([{ path: workspace, name: 'Petstore' }]);
    });

    it('searches a folder whose workspace.yml belongs to another tool like any folder', async () => {
      const folderPath = makeFolder('build');
      fs.writeFileSync(path.join(folderPath, 'workspace.yml'), 'name: build\nsteps: []\n');
      const collection = makeBruCollection('Api', 'build', 'api');

      const result = await findCollectionsInFolders([folderPath]);

      expect(result.folders).toEqual([folderSummary(folderPath, 'folder', [collection])]);
    });

    it('reports each workspace among several picked folders with the collections inside it', async () => {
      const workspace = makeWorkspace([], 'petstore');
      const inside = makeYmlCollection('Orders', 'petstore', 'collections', 'orders');
      const emptyWorkspace = makeWorkspace([], 'team');
      const collection = makeBruCollection('Api', 'api');

      const result = await findCollectionsInFolders([workspace, emptyWorkspace, collection]);

      expect(result.folders).toEqual([
        folderSummary(workspace, 'workspace', [inside]),
        folderSummary(emptyWorkspace, 'workspace'),
        folderSummary(collection, 'collection', [collection])
      ]);
    });

    (canMakePipes ? it : it.skip)('does not wait on a named pipe or a link to one in place of workspace.yml', async () => {
      const pipeFolder = makeFolder('pipe');
      execFileSync('mkfifo', [path.join(pipeFolder, 'workspace.yml')]);
      const linkFolder = makeFolder('link');
      fs.symlinkSync(path.join(pipeFolder, 'workspace.yml'), path.join(linkFolder, 'workspace.yml'));

      const result = await findCollectionsInFolders([pipeFolder, linkFolder]);

      expect(result.folders).toEqual([folderSummary(pipeFolder, 'folder'), folderSummary(linkFolder, 'folder')]);
    });
  });

  it('does not look for importable files when several folders are picked', async () => {
    const exports = makeFolder('exports');
    fs.writeFileSync(path.join(exports, 'openapi.yaml'), 'openapi: 3.0.0\n');
    const other = makeFolder('other');

    const result = await findCollectionsInFolders([exports, other]);

    expect(result.folders).toEqual([folderSummary(exports, 'folder'), folderSummary(other, 'folder')]);
  });

  it('does not look for importable files in a folder that has collections', async () => {
    const workspace = makeFolder('workspace');
    fs.writeFileSync(path.join(workspace, 'openapi.yaml'), 'openapi: 3.0.0\n');
    const collection = makeBruCollection('Api', 'workspace', 'api');

    const result = await findCollectionsInFolders([workspace]);

    expect(result.folders).toEqual([folderSummary(workspace, 'folder', [collection])]);
  });

  it('reports missing paths and files as problems', async () => {
    const missing = path.join(tempDir, 'missing');
    const file = path.join(tempDir, 'notes.txt');
    fs.writeFileSync(file, 'notes');

    const result = await findCollectionsInFolders([missing, file]);

    expect(result.folders).toEqual([folderSummary(missing, 'not-found'), folderSummary(file, 'not-a-folder')]);
  });

  (canRemoveReadAccess ? it : it.skip)('reports a picked folder it cannot read as no-access', async () => {
    const locked = makeFolder('locked');
    fs.chmodSync(locked, 0o000);

    try {
      const result = await findCollectionsInFolders([locked]);

      expect(result.folders).toEqual([folderSummary(locked, 'no-access')]);
    } finally {
      fs.chmodSync(locked, 0o755);
    }
  });

  it('lists each collection once when picked folders overlap', async () => {
    const parent = makeFolder('parent');
    const child = makeFolder('parent', 'child');
    const collection = makeBruCollection('Shared', 'parent', 'child', 'shared');

    const result = await findCollectionsInFolders([child, parent, parent]);

    expect(result.collections).toEqual([{ path: collection, name: 'Shared' }]);
    expect(result.folders.map((folder) => folder.collectionPaths)).toEqual([[collection], [collection], [collection]]);
  });

  it('matches folders by real path when one pick is a link to another', async () => {
    const real = makeFolder('real');
    const collection = makeBruCollection('Linked', 'real', 'linked');
    const alias = path.join(tempDir, 'alias');
    fs.symlinkSync(real, alias, folderLinkType);

    const result = await findCollectionsInFolders([real, alias]);

    expect(result.collections).toEqual([{ path: collection, name: 'Linked' }]);
    expect(result.folders.map((folder) => [folder.status, folder.collectionPaths])).toEqual([
      ['folder', [collection]],
      ['folder', [collection]]
    ]);
  });

  it('does not list a picked collection again when another pick is inside it', async () => {
    const outer = makeBruCollection('Outer', 'outer');
    const inner = makeFolder('outer', 'requests');
    const nested = makeBruCollection('Nested', 'outer', 'requests', 'nested');

    const result = await findCollectionsInFolders([outer, inner]);

    expect(result.folders).toEqual([folderSummary(outer, 'collection', [outer]), folderSummary(inner, 'folder', [nested])]);
  });

  it('still recognises a picked collection after an earlier pick used up the budget', async () => {
    makeFolder('large', 'a', 'b');
    makeFolder('large', 'c', 'd');
    const collection = makeBruCollection('Late', 'late');

    const result = await findCollectionsInFolders([path.join(tempDir, 'large'), collection], { maxFolders: 2 });

    expect(result.stoppedEarly).toBe(true);
    expect(result.folders[1]).toEqual(folderSummary(collection, 'collection', [collection]));
  });

  it('skips excluded folders', async () => {
    const appData = makeFolder('app-data');
    const transient = makeFolder('app-data', 'tmp', 'transient');
    makeBruCollection('Scratch', 'app-data', 'tmp', 'transient', '123', 'bruno-scratch-1');

    const result = await findCollectionsInFolders([appData], { excludedFolders: [transient] });

    expect(result.collections).toEqual([]);
  });

  it('accepts an excluded folder that does not exist yet', async () => {
    const collection = makeBruCollection('Kept', 'kept');

    const result = await findCollectionsInFolders([tempDir], { excludedFolders: [path.join(tempDir, 'not-created')] });

    expect(result.collections).toEqual([{ path: collection, name: 'Kept' }]);
  });

  it('says when it stopped before searching every folder', async () => {
    makeFolder('a', 'b', 'c');
    makeBruCollection('Late', 'd', 'e', 'f', 'late');

    const result = await findCollectionsInFolders([tempDir], { maxFolders: 2 });

    expect(result.stoppedEarly).toBe(true);
    expect(result.collections).toEqual([]);
  });

  it('names every collection when there are more than it reads at once', async () => {
    const workspace = makeFolder('many');
    const expected = Array.from({ length: 40 }, (_unused, index) => {
      const name = `Collection ${index}`;
      return { path: makeBruCollection(name, 'many', `collection-${index}`), name };
    });

    const result = await findCollectionsInFolders([workspace]);

    expect(result.collections).toHaveLength(40);
    expect(result.collections).toEqual(expect.arrayContaining(expected));
  });

  it('stops when the search is cancelled', async () => {
    const controller = new AbortController();
    controller.abort();

    await expect(findCollectionsInFolders([tempDir], { signal: controller.signal })).rejects.toMatchObject({
      name: 'AbortError'
    });
  });

  it('finds collections in hidden and build folders but not in .git or node_modules when searching a whole repository', async () => {
    const repository = makeFolder('repository');
    makeBruCollection('Git', 'repository', '.git', 'hooks', 'git');
    makeBruCollection('Fixture', 'repository', 'node_modules', 'package', 'fixture');
    const hidden = makeBruCollection('Hidden', 'repository', '.hidden', 'hidden');
    const built = makeBruCollection('Built', 'repository', 'build', 'built');
    const dist = makeYmlCollection('Dist', 'repository', 'dist', 'dist');

    const result = await findCollectionsInFolders([repository], { wholeRepository: true });

    expect(result.collections).toEqual(expect.arrayContaining([
      { path: hidden, name: 'Hidden' },
      { path: built, name: 'Built' },
      { path: dist, name: 'Dist' }
    ]));
    expect(result.collections).toHaveLength(3);
    expect(result.brokenCollectionPaths).toEqual([]);
  });

  it('finds collections nested inside a cloned collection when searching a whole repository', async () => {
    const repository = makeBruCollection('Root', 'repository');
    const nested = makeYmlCollection('Nested', 'repository', 'examples', 'nested');
    const broken = makeBrokenCollection('repository', 'examples', 'broken');

    const result = await findCollectionsInFolders([repository], { wholeRepository: true });

    expect(result.collections).toEqual(expect.arrayContaining([
      { path: repository, name: 'Root' },
      { path: nested, name: 'Nested' }
    ]));
    expect(result.collections).toHaveLength(2);
    expect(result.brokenCollectionPaths).toEqual([broken]);
  });

  describe('search locations', () => {
    const isInSearchLocations = async (pickedFolder, searchLocationPaths) => {
      const result = await findCollectionsInFolders([pickedFolder], { searchLocationPaths });
      return result.folders[0].isInSearchLocations;
    };

    it('marks a picked folder that is a search location', async () => {
      const projects = makeFolder('projects');
      makeBruCollection('Payments', 'projects', 'payments');

      await expect(isInSearchLocations(projects, [projects])).resolves.toBe(true);
    });

    it('marks a picked folder inside a search location, however deep', async () => {
      const documents = makeFolder('Documents');
      const nested = makeFolder('Documents', 'bruno', 'team');
      makeBruCollection('Payments', 'Documents', 'bruno', 'team', 'payments');

      await expect(isInSearchLocations(nested, [documents])).resolves.toBe(true);
    });

    it('marks a picked folder inside any of several search locations', async () => {
      const work = makeFolder('work');
      const projects = makeFolder('projects');
      const api = makeBruCollection('API', 'projects', 'api');

      await expect(isInSearchLocations(api, [work, projects])).resolves.toBe(true);
    });

    it('does not mark a folder whose name only starts with the name of a search location', async () => {
      const projects = makeFolder('projects');
      const oldProjects = makeFolder('projects-old');
      makeBruCollection('Payments', 'projects-old', 'payments');

      await expect(isInSearchLocations(oldProjects, [projects])).resolves.toBe(false);
    });

    it('does not mark a folder that holds a search location', async () => {
      const documents = makeFolder('Documents');
      const bruno = makeFolder('Documents', 'bruno');
      makeBruCollection('Payments', 'Documents', 'bruno', 'payments');
      makeBruCollection('Orders', 'Documents', 'orders');

      await expect(isInSearchLocations(documents, [bruno])).resolves.toBe(false);
    });

    it('matches a folder picked through a link by the folder the link points to', async () => {
      const projects = makeFolder('projects');
      const team = makeFolder('projects', 'team');
      makeBruCollection('Payments', 'projects', 'team', 'payments');
      const link = path.join(makeFolder('shortcuts'), 'team');
      fs.symlinkSync(team, link, folderLinkType);

      await expect(isInSearchLocations(link, [projects])).resolves.toBe(true);
    });

    it('matches a search location saved through a link by the folder the link points to', async () => {
      const projects = makeFolder('projects');
      const team = makeFolder('projects', 'team');
      makeBruCollection('Payments', 'projects', 'team', 'payments');
      const link = path.join(makeFolder('shortcuts'), 'projects');
      fs.symlinkSync(projects, link, folderLinkType);

      await expect(isInSearchLocations(team, [link])).resolves.toBe(true);
    });

    it('ignores a search location that does not exist', async () => {
      const projects = makeFolder('projects');
      makeBruCollection('Payments', 'projects', 'payments');

      await expect(isInSearchLocations(projects, [path.join(tempDir, 'gone')])).resolves.toBe(false);
    });

    it('marks no folder when no search locations are given', async () => {
      const projects = makeFolder('projects');
      makeBruCollection('Payments', 'projects', 'payments');

      const result = await findCollectionsInFolders([projects]);

      expect(result.folders[0].isInSearchLocations).toBe(false);
    });

    it('does not mark a picked folder that cannot be read', async () => {
      const projects = makeFolder('projects');

      await expect(isInSearchLocations(path.join(projects, 'gone'), [projects])).resolves.toBe(false);
    });
  });
});
