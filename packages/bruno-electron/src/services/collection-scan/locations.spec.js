const os = require('node:os');
const path = require('node:path');
const { buildScanLocations, filterCollectionsInSearch, isComputerLocation } = require('./locations');

const originalPlatform = Object.getOwnPropertyDescriptor(process, 'platform');
const root = path.parse(os.tmpdir()).root;
const at = (...segments) => path.join(root, 'data', ...segments);
const idOf = (folderPath) => (process.platform === 'win32' ? folderPath.toLowerCase() : folderPath);

const buildLocations = ({ defaultLocation = at('bruno'), searchFolders = [], searchWholeComputer = false, ...inputs } = {}) =>
  buildScanLocations({
    preferences: { general: { defaultLocation }, openCollection: { searchFolders, searchWholeComputer } },
    documentsPath: at('documents'),
    defaultWorkspacePath: at('workspaces', 'default'),
    lastOpenedWorkspacePaths: [],
    homePath: at('home'),
    systemRoot: root,
    isFolder: async () => true,
    ...inputs
  });

const pathsAndKinds = (locations) => locations.map((location) => [location.path, location.kind]);

describe('buildScanLocations', () => {
  afterEach(() => {
    Object.defineProperty(process, 'platform', originalPlatform);
  });

  it('lists the default location, Documents, workspaces, search folders, home and the rest of the computer in that order', async () => {
    const locations = await buildLocations({
      lastOpenedWorkspacePaths: [at('workspaces', 'team')],
      searchFolders: [at('projects'), at('archive')],
      searchWholeComputer: true
    });

    expect(pathsAndKinds(locations)).toEqual([
      [at('bruno'), 'default-location'],
      [at('documents', 'bruno'), 'documents'],
      [at('workspaces', 'default'), 'workspace'],
      [at('workspaces', 'team'), 'workspace'],
      [at('projects'), 'user'],
      [at('archive'), 'user'],
      [at('home'), 'home'],
      [root, 'computer']
    ]);
  });

  it('leaves out a default location, Documents or workspace that is not a folder, but keeps search folders, home and the computer unchecked', async () => {
    const isFolder = jest.fn(async (folderPath) => folderPath === at('workspaces', 'team'));

    const locations = await buildLocations({
      isFolder,
      lastOpenedWorkspacePaths: [at('workspaces', 'team')],
      searchFolders: [at('missing-folder')],
      searchWholeComputer: true
    });

    expect(pathsAndKinds(locations)).toEqual([
      [at('workspaces', 'team'), 'workspace'],
      [at('missing-folder'), 'user'],
      [at('home'), 'home'],
      [root, 'computer']
    ]);
    expect(isFolder.mock.calls.map(([folderPath]) => folderPath)).toEqual([
      at('bruno'),
      at('documents', 'bruno'),
      at('workspaces', 'default'),
      at('workspaces', 'team')
    ]);
  });

  it('adds home and the rest of the computer only when the whole computer search is on', async () => {
    const locations = await buildLocations({ searchWholeComputer: false });

    expect(locations.map((location) => location.kind)).not.toContain('home');
    expect(locations.map((location) => location.kind)).not.toContain('computer');
  });

  it('gives the rest of the computer a fixed id, so a search folder at the system root stays its own row', async () => {
    const locations = await buildLocations({ searchFolders: [root], searchWholeComputer: true });

    expect(locations.slice(-3)).toEqual([
      { id: idOf(root), path: root, kind: 'user' },
      { id: idOf(at('home')), path: at('home'), kind: 'home' },
      { id: 'computer', path: root, kind: 'computer' }
    ]);
  });

  it('checks the folders at the same time', async () => {
    const answers = [];
    const isFolder = jest.fn(() => new Promise((resolve) => answers.push(resolve)));

    const building = buildLocations({ isFolder, lastOpenedWorkspacePaths: [at('workspaces', 'team')] });

    expect(isFolder).toHaveBeenCalledTimes(4);
    answers.forEach((answer) => answer(true));
    expect(await building).toHaveLength(4);
  });

  it('ignores entries that are not absolute paths', async () => {
    const locations = await buildLocations({
      defaultLocation: '',
      defaultWorkspacePath: '',
      lastOpenedWorkspacePaths: [null, 42, path.join('relative', 'workspace'), at('workspaces', 'team')]
    });

    expect(pathsAndKinds(locations)).toEqual([
      [at('documents', 'bruno'), 'documents'],
      [at('workspaces', 'team'), 'workspace']
    ]);
  });

  it('uses the resolved path as the id, so a trailing separator does not add a second row', async () => {
    const locations = await buildLocations({
      defaultLocation: [at('team'), '..', 'bruno'].join(path.sep),
      searchFolders: [`${at('projects')}${path.sep}`, at('projects')]
    });

    expect(locations.filter((location) => ['default-location', 'user'].includes(location.kind))).toEqual([
      { id: idOf(at('bruno')), path: at('bruno'), kind: 'default-location' },
      { id: idOf(at('projects')), path: at('projects'), kind: 'user' }
    ]);
  });

  it('folds Documents that match the default location into the default row', async () => {
    const locations = await buildLocations({ documentsPath: at() });

    expect(pathsAndKinds(locations)).toEqual([
      [at('bruno'), 'default-location'],
      [at('workspaces', 'default'), 'workspace']
    ]);
  });

  it('shows a search folder that matches a default location or a workspace as the user’s own row, so it can be removed', async () => {
    const locations = await buildLocations({
      lastOpenedWorkspacePaths: [at('workspaces', 'team')],
      searchFolders: [at('workspaces', 'team'), at('bruno')]
    });

    expect(pathsAndKinds(locations)).toEqual([
      [at('documents', 'bruno'), 'documents'],
      [at('workspaces', 'default'), 'workspace'],
      [at('workspaces', 'team'), 'user'],
      [at('bruno'), 'user']
    ]);
  });

  it('keeps a search folder that matches a default location which is not a folder', async () => {
    const locations = await buildLocations({
      isFolder: async (folderPath) => folderPath !== at('bruno'),
      searchFolders: [at('bruno')]
    });

    expect(locations.find((location) => location.path === at('bruno'))).toEqual({
      id: idOf(at('bruno')),
      path: at('bruno'),
      kind: 'user'
    });
  });

  it('compares folders without case on Windows', async () => {
    Object.defineProperty(process, 'platform', { value: 'win32' });

    const locations = await buildLocations({ searchFolders: [at('Team', 'Projects'), at('team', 'projects')] });

    expect(locations.filter((location) => location.kind === 'user')).toEqual([
      { id: at('Team', 'Projects').toLowerCase(), path: at('Team', 'Projects'), kind: 'user' }
    ]);
  });
});

describe('isComputerLocation', () => {
  it('is true only for the rest of the computer', () => {
    expect(isComputerLocation({ id: 'computer', path: root, kind: 'computer' })).toBe(true);
    expect(isComputerLocation({ id: at('home'), path: at('home'), kind: 'home' })).toBe(false);
  });
});

describe('filterCollectionsInSearch', () => {
  const work = { id: idOf(at('work')), path: at('work'), kind: 'default-location' };
  const team = { id: idOf(at('team')), path: at('team'), kind: 'workspace' };
  const computer = { id: 'computer', path: root, kind: 'computer' };
  const payments = { path: at('work', 'payments'), name: 'Payments', mtime: 1 };
  const inWork = { path: at('work'), name: 'Work', mtime: 0 };
  const nearWork = { path: at('workshop', 'api'), name: 'Workshop', mtime: 0 };
  const elsewhere = { path: at('elsewhere', 'api'), name: 'API', mtime: 0 };
  const collections = [payments, inWork, nearWork, elsewhere];

  it('keeps every collection when the rest of the computer is searched', () => {
    expect(filterCollectionsInSearch(collections, [work, computer])).toBe(collections);
  });

  it('keeps only the collections in or inside a searched folder otherwise', () => {
    expect(filterCollectionsInSearch(collections, [team, work])).toEqual([payments, inWork]);
  });

  it('keeps nothing when nothing is searched', () => {
    expect(filterCollectionsInSearch(collections, [])).toEqual([]);
  });

  it('matches a folder however its path is spelled', () => {
    const spelledDifferently = { ...payments, path: [at('work', 'docs'), '..', 'payments', ''].join(path.sep) };

    expect(filterCollectionsInSearch([spelledDifferently], [work])).toEqual([spelledDifferently]);
  });
});
