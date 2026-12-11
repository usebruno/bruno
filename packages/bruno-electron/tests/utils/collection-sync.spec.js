const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { describe, it, expect, beforeEach, afterEach } = require('@jest/globals');
const {
  hashCollectionFiles,
  planCollectionSync,
  resolvePlanConflicts,
  alignToDisk,
  applyCollectionSync,
  hashContent
} = require('../../src/utils/collection-sync');

const writeFiles = (dir, files) => {
  Object.entries(files).forEach(([name, content]) => {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), content);
  });
};

describe('hashCollectionFiles', () => {
  let dir;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'collection-sync-'));
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });

  it('skips local state, dependencies and version control, in any case', () => {
    writeFiles(dir, {
      'opencollection.yml': 'a',
      '.env': 's',
      '.env.production': 's',
      'Users/.ENV': 's',
      '.git/HEAD': 'h',
      'Node_Modules/x.js': 'x',
      'Users/List.yml': 'l'
    });
    expect([...hashCollectionFiles(dir).keys()].sort()).toEqual(['Users/List.yml', 'opencollection.yml']);
  });
});

describe('planCollectionSync', () => {
  const remote = (files) => new Map(Object.entries(files).map(([name, content]) => [name, Buffer.from(content)]));
  const local = (files) => new Map(Object.entries(files).map(([name, content]) => [name, hashContent(Buffer.from(content))]));
  const synced = (files) => Object.fromEntries(Object.entries(files).map(([name, content]) => [name, hashContent(Buffer.from(content))]));

  it('adds new files and updates changed ones', () => {
    const plan = planCollectionSync(local({ 'a.yml': 'old', 'b.yml': 'same' }), remote({ 'a.yml': 'new', 'b.yml': 'same', 'c.yml': 'c' }));
    expect(plan.added).toEqual(['c.yml']);
    expect(plan.updated).toEqual([{ path: 'a.yml', locallyChanged: false }]);
    expect(plan.removed).toEqual([]);
  });

  it('removes only files an earlier sync wrote', () => {
    const plan = planCollectionSync(
      local({ 'gone.yml': 'g', 'mine.yml': 'm' }),
      remote({}),
      synced({ 'gone.yml': 'g' })
    );
    expect(plan.removed).toEqual([{ path: 'gone.yml', locallyChanged: false }]);
  });

  it('marks files the user changed since the last sync', () => {
    const plan = planCollectionSync(
      local({ 'a.yml': 'edited', 'b.yml': 'edited' }),
      remote({ 'a.yml': 'new' }),
      synced({ 'a.yml': 'old', 'b.yml': 'old' })
    );
    expect(plan.updated).toEqual([{ path: 'a.yml', locallyChanged: true }]);
    expect(plan.removed).toEqual([{ path: 'b.yml', locallyChanged: true }]);
  });

  it('updates an environment the user left as the last sync wrote it', () => {
    const plan = planCollectionSync(
      local({ 'environments/Example.yml': 'v1' }),
      remote({ 'environments/Example.yml': 'v2' }),
      synced({ 'environments/Example.yml': 'v1' })
    );
    expect(plan.updated).toEqual([{ path: 'environments/Example.yml', locallyChanged: false }]);
    expect(plan.kept).toEqual([]);
  });

  it('never changes an environment the user changed or a sync did not write, never removes one, and adds new ones', () => {
    const plan = planCollectionSync(
      local({ 'environments/Example.yml': 'my values', 'environments/Old.yml': 'o', 'environments/Mine.yml': 'm' }),
      remote({ 'environments/Example.yml': 'shipped values', 'environments/New.yml': 'n' }),
      synced({ 'environments/Example.yml': 'shipped values', 'environments/Old.yml': 'o' })
    );
    expect(plan.added).toEqual(['environments/New.yml']);
    expect(plan.updated).toEqual([]);
    expect(plan.removed).toEqual([]);
    expect(plan.kept).toEqual(['environments/Example.yml']);
  });
});

describe('applyCollectionSync', () => {
  let dir;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'collection-sync-'));
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });

  const syncedOf = (files) => Object.fromEntries(Object.entries(files).map(([name, content]) => [name, hashContent(Buffer.from(content))]));
  const sync = (remote, syncedHashes = {}) => {
    const localHashes = hashCollectionFiles(dir);
    const remoteFiles = alignToDisk(dir, new Map(Object.entries(remote).map(([name, content]) => [name, Buffer.from(content)])), localHashes, syncedHashes);
    const plan = resolvePlanConflicts(dir, planCollectionSync(localHashes, remoteFiles, syncedHashes));
    return { plan, ...applyCollectionSync(dir, plan, remoteFiles, localHashes, syncedHashes) };
  };
  const ignoresCase = () => fs.existsSync(path.join(dir, 'OPENCOLLECTION.YML'));

  it('writes, removes and reports what the source owns', () => {
    writeFiles(dir, { 'opencollection.yml': 'v1', 'Old/Request.yml': 'r', 'environments/Mine.yml': 'm' });
    const remoteFiles = new Map([['opencollection.yml', Buffer.from('v2')], ['New/Request.yml', Buffer.from('n')]]);
    const plan = planCollectionSync(hashCollectionFiles(dir), remoteFiles, { 'opencollection.yml': hashContent(Buffer.from('v1')), 'Old/Request.yml': hashContent(Buffer.from('r')) });

    const { syncedHashes } = applyCollectionSync(dir, plan, remoteFiles, hashCollectionFiles(dir));

    expect(fs.readFileSync(path.join(dir, 'opencollection.yml'), 'utf8')).toBe('v2');
    expect(fs.readFileSync(path.join(dir, 'New/Request.yml'), 'utf8')).toBe('n');
    expect(fs.existsSync(path.join(dir, 'Old'))).toBe(false);
    expect(fs.readFileSync(path.join(dir, 'environments/Mine.yml'), 'utf8')).toBe('m');
    expect(Object.keys(syncedHashes).sort()).toEqual(['New/Request.yml', 'opencollection.yml']);
  });

  it('owns only files it wrote or that match the source, and keeps what earlier syncs owned', () => {
    writeFiles(dir, { 'opencollection.yml': 'v1', 'environments/Example.yml': 'mine', 'environments/Old.yml': 'o' });
    const { syncedHashes } = sync(
      { 'opencollection.yml': 'v1', 'environments/Example.yml': 'shipped', 'New.yml': 'n' },
      syncedOf({ 'environments/Old.yml': 'o' })
    );
    expect(syncedHashes).toEqual(syncedOf({ 'opencollection.yml': 'v1', 'New.yml': 'n', 'environments/Old.yml': 'o' }));
  });

  it('never loses a file the source renames to another case', () => {
    writeFiles(dir, { 'opencollection.yml': 'v1', 'users.yml': 'u' });
    const { plan } = sync({ 'opencollection.yml': 'v1', 'Users.yml': 'U' }, syncedOf({ 'users.yml': 'u' }));
    expect(plan.conflicts).toEqual([]);
    // Where case is ignored it is the same file, updated in place; elsewhere the old name is removed.
    const files = fs.readdirSync(dir).filter((name) => name.toLowerCase() === 'users.yml');
    expect(files).toEqual([ignoresCase() ? 'users.yml' : 'Users.yml']);
    expect(fs.readFileSync(path.join(dir, files[0]), 'utf8')).toBe('U');
  });

  it('updates an environment it wrote into a folder spelled Environments on disk', () => {
    writeFiles(dir, { 'opencollection.yml': 'v1', 'Environments/New.yml': 'v1' });
    const { plan } = sync({ 'opencollection.yml': 'v1', 'environments/New.yml': 'v2' }, syncedOf({ 'Environments/New.yml': 'v1' }));
    if (ignoresCase()) {
      expect(plan.updated).toEqual([{ path: 'Environments/New.yml', locallyChanged: false }]);
      expect(fs.readFileSync(path.join(dir, 'Environments/New.yml'), 'utf8')).toBe('v2');
    } else {
      expect(plan.added).toEqual(['environments/New.yml']);
    }
  });

  it('flags a file no sync wrote before replacing it, once the collection has synced', () => {
    writeFiles(dir, { 'opencollection.yml': 'v1', 'Users/Mine.yml': 'mine' });
    expect(sync({ 'opencollection.yml': 'v1', 'Users/Mine.yml': 'theirs' }, syncedOf({ 'opencollection.yml': 'v1' })).plan.updated)
      .toEqual([{ path: 'Users/Mine.yml', locallyChanged: true }]);
  });

  it('replaces the source\'s files on a first sync without flagging them', () => {
    writeFiles(dir, { 'opencollection.yml': 'v1', 'Users/List.yml': 'old' });
    expect(sync({ 'opencollection.yml': 'v1', 'Users/List.yml': 'new' }).plan.updated).toEqual([{ path: 'Users/List.yml', locallyChanged: false }]);
  });

  it('leaves alone a file edited after the plan was made', () => {
    writeFiles(dir, { 'opencollection.yml': 'v1', 'a.yml': 'a1', 'gone.yml': 'g' });
    const localHashes = hashCollectionFiles(dir);
    const remoteFiles = new Map([['opencollection.yml', Buffer.from('v1')], ['a.yml', Buffer.from('a2')]]);
    const plan = planCollectionSync(localHashes, remoteFiles, syncedOf({ 'a.yml': 'a1', 'gone.yml': 'g' }));
    writeFiles(dir, { 'a.yml': 'edited', 'gone.yml': 'edited' });
    const { skipped, syncedHashes } = applyCollectionSync(dir, plan, remoteFiles, localHashes, syncedOf({ 'a.yml': 'a1', 'gone.yml': 'g' }));
    expect(skipped).toEqual(['a.yml', 'gone.yml']);
    expect(fs.readFileSync(path.join(dir, 'a.yml'), 'utf8')).toBe('edited');
    expect(fs.readFileSync(path.join(dir, 'gone.yml'), 'utf8')).toBe('edited');
    expect(syncedHashes['a.yml']).toBe(hashContent(Buffer.from('a1')));
  });

  it('replaces a folder that holds only empty folders with a file', () => {
    writeFiles(dir, { 'opencollection.yml': 'v1', 'Orders/List.yml': 'l' });
    fs.mkdirSync(path.join(dir, 'Orders', 'Empty', 'Deeper'), { recursive: true });
    const { plan, skipped } = sync({ 'opencollection.yml': 'v1', 'Orders': 'file' }, syncedOf({ 'Orders/List.yml': 'l' }));
    expect(plan.conflicts).toEqual([]);
    expect(skipped).toEqual([]);
    expect(fs.readFileSync(path.join(dir, 'Orders'), 'utf8')).toBe('file');
  });

  it('never overwrites the user\'s file through another case of its name', () => {
    writeFiles(dir, { 'opencollection.yml': 'v1', 'users.yml': 'mine' });
    sync({ 'opencollection.yml': 'v1', 'Users.yml': 'U' });
    // Case-insensitive filesystems leave Users.yml out; case-sensitive ones write it next to users.yml.
    expect(fs.readdirSync(dir).filter((name) => name === 'users.yml').length).toBe(1);
    expect(fs.readFileSync(path.join(dir, fs.readdirSync(dir).find((name) => name === 'users.yml')), 'utf8')).toBe('mine');
  });

  it('keeps an environment the source dropped, also in a folder spelled Environments', () => {
    writeFiles(dir, { 'opencollection.yml': 'v1', 'Environments/Example.yml': 'e' });
    const { plan } = sync({ 'opencollection.yml': 'v1' }, syncedOf({ 'Environments/Example.yml': 'e' }));
    expect(plan.removed).toEqual([]);
    expect(fs.existsSync(path.join(dir, 'Environments/Example.yml'))).toBe(true);
  });

  it('writes only one of two source files that are the same file on this filesystem', () => {
    writeFiles(dir, { 'opencollection.yml': 'v1' });
    const { plan } = sync({ 'opencollection.yml': 'v1', 'Users/List.yml': 'L', 'Users/list.yml': 'l' });
    const ignoresCase = fs.existsSync(path.join(dir, 'OPENCOLLECTION.YML'));
    expect(plan.conflicts.length).toBe(ignoresCase ? 1 : 0);
    expect(fs.readdirSync(path.join(dir, 'Users')).length).toBe(ignoresCase ? 1 : 2);
  });

  it('records a written file under the spelling it has on disk', () => {
    writeFiles(dir, { 'opencollection.yml': 'v1', 'Users/Mine.yml': 'm' });
    const { syncedHashes } = sync({ 'opencollection.yml': 'v1', 'users/a.yml': 'a' });
    const onDisk = fs.readdirSync(dir).includes('users') ? 'users/a.yml' : 'Users/a.yml';
    expect(syncedHashes[onDisk]).toBe(hashContent(Buffer.from('a')));
  });

  it('replaces a file it wrote with a folder, and a folder of files it wrote with a file', () => {
    writeFiles(dir, { 'opencollection.yml': 'v1', 'Users': 'file', 'Orders/List.yml': 'l' });
    const { plan } = sync(
      { 'opencollection.yml': 'v1', 'Users/List.yml': 'u', 'Orders': 'file' },
      syncedOf({ 'Users': 'file', 'Orders/List.yml': 'l' })
    );
    expect(plan.conflicts).toEqual([]);
    expect(fs.readFileSync(path.join(dir, 'Users/List.yml'), 'utf8')).toBe('u');
    expect(fs.readFileSync(path.join(dir, 'Orders'), 'utf8')).toBe('file');
  });

  it('leaves out files where the user\'s own files are in the way', () => {
    writeFiles(dir, { 'opencollection.yml': 'v1', 'Users': 'mine', 'Orders/Mine.yml': 'm' });
    const { plan, syncedHashes } = sync({ 'opencollection.yml': 'v1', 'Users/List.yml': 'u', 'Orders': 'file' });
    expect(plan.conflicts).toEqual(['Orders', 'Users/List.yml']);
    expect(fs.readFileSync(path.join(dir, 'Users'), 'utf8')).toBe('mine');
    expect(fs.readFileSync(path.join(dir, 'Orders/Mine.yml'), 'utf8')).toBe('m');
    expect(Object.keys(syncedHashes)).toEqual(['opencollection.yml']);
  });

  it('refuses to write through a symlinked folder', () => {
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'collection-sync-outside-'));
    try {
      writeFiles(dir, { 'opencollection.yml': 'v1' });
      fs.symlinkSync(outside, path.join(dir, 'Linked'), process.platform === 'win32' ? 'junction' : 'dir');
      const remoteFiles = new Map([['Linked/escape.yml', Buffer.from('x')]]);
      expect(() => applyCollectionSync(dir, { added: ['Linked/escape.yml'], updated: [], removed: [], kept: [], conflicts: [] }, remoteFiles))
        .toThrow('outside the collection');
      expect(fs.existsSync(path.join(outside, 'escape.yml'))).toBe(false);
    } finally {
      fs.rmSync(outside, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  });

  it('writes a file whose name starts with two dots', () => {
    writeFiles(dir, { 'opencollection.yml': 'v1' });
    sync({ 'opencollection.yml': 'v1', '..notes.yml': 'n' });
    expect(fs.readFileSync(path.join(dir, '..notes.yml'), 'utf8')).toBe('n');
  });

  it('changes nothing when the plan writes a name both as a file and as a folder', () => {
    writeFiles(dir, { 'opencollection.yml': 'v1', 'gone.yml': 'g' });
    const remoteFiles = new Map([['assets', Buffer.from('f')], ['assets/icon.png', Buffer.from('i')]]);
    const plan = { added: ['assets', 'assets/icon.png'], updated: [], removed: [{ path: 'gone.yml', locallyChanged: false }], kept: [], conflicts: [] };
    expect(() => applyCollectionSync(dir, plan, remoteFiles)).toThrow('both as a file and as the folder');
    expect(fs.existsSync(path.join(dir, 'gone.yml'))).toBe(true);
  });

  it('changes nothing when one of the paths is refused', () => {
    writeFiles(dir, { 'opencollection.yml': 'v1', 'gone.yml': 'g' });
    const remoteFiles = new Map([['new.yml', Buffer.from('n')], ['../escape.yml', Buffer.from('x')]]);
    const plan = { added: ['new.yml', '../escape.yml'], updated: [], removed: [{ path: 'gone.yml', locallyChanged: false }], kept: [], conflicts: [] };
    expect(() => applyCollectionSync(dir, plan, remoteFiles)).toThrow('outside the collection');
    expect(fs.existsSync(path.join(dir, 'gone.yml'))).toBe(true);
    expect(fs.existsSync(path.join(dir, 'new.yml'))).toBe(false);
  });

  it('refuses to write outside the collection', () => {
    const remoteFiles = new Map([['../escape.yml', Buffer.from('x')]]);
    expect(() => applyCollectionSync(dir, { added: ['../escape.yml'], updated: [], removed: [], kept: [] }, remoteFiles)).toThrow('outside the collection');
  });
});
