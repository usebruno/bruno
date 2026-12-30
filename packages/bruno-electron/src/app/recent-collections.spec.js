jest.mock('node:fs/promises', () => ({ readdir: jest.fn(), lstat: jest.fn(), stat: jest.fn(), realpath: jest.fn() }));
jest.mock('node:os', () => ({ homedir: jest.fn() }));
jest.mock('../services/recent-collections', () => ({
  list: jest.fn(),
  recordOpened: jest.fn(),
  recordRemoved: jest.fn(),
  remove: jest.fn(),
  updatePath: jest.fn(),
  updateName: jest.fn()
}));
jest.mock('../utils/filesystem', () => ({ isDirectory: jest.fn() }));
jest.mock('./collections', () => ({ openCollection: jest.fn() }));

const path = require('node:path');
const { readdir, lstat, stat, realpath } = require('node:fs/promises');
const { homedir } = require('node:os');
const recentCollections = require('../services/recent-collections');
const { isDirectory } = require('../utils/filesystem');
const { openCollection } = require('./collections');
const {
  recordRecentCollectionsOpened,
  removeRecentCollections,
  removeGoneRecentCollections,
  removeDeletedAndListRecentCollections,
  updateRecentCollectionPath,
  updateRecentCollectionName,
  recordRecentCollectionRemoved,
  openCollectionFromRecentMenu,
  isVolumeReachable,
  setRecentCollectionsWindow
} = require('./recent-collections');

const originalPlatform = Object.getOwnPropertyDescriptor(process, 'platform');

const onPlatform = (platform) => Object.defineProperty(process, 'platform', { value: platform });

const fsError = (code) => Object.assign(new Error(code), { code });

const waitForBroadcast = () => new Promise((resolve) => setImmediate(resolve));

const onFolders = (devices, links = {}) => {
  const resolveLink = (folderPath) => links[folderPath] ?? folderPath;
  const statOf = (folderPath) => {
    const target = resolveLink(folderPath);
    if (devices[target] === undefined) {
      throw fsError('ENOENT');
    }
    return { dev: devices[target], isDirectory: () => true, isSymbolicLink: () => false };
  };
  stat.mockImplementation(async (folderPath) => statOf(folderPath));
  lstat.mockImplementation(async (folderPath) => (links[folderPath] ? { isDirectory: () => false, isSymbolicLink: () => true } : statOf(folderPath)));
  realpath.mockImplementation(async (folderPath) => {
    statOf(folderPath);
    return resolveLink(folderPath);
  });
  readdir.mockImplementation(async (folderPath) => {
    statOf(folderPath);
    return [...Object.keys(devices), ...Object.keys(links)]
      .filter((other) => path.dirname(other) === resolveLink(folderPath))
      .map((other) => path.basename(other));
  });
};

describe('recent collections', () => {
  let mainWindow;

  beforeEach(() => {
    jest.resetAllMocks();
    mainWindow = { isDestroyed: jest.fn(() => false), webContents: { send: jest.fn() } };
    readdir.mockResolvedValue(['orders']);
    lstat.mockRejectedValue(fsError('ENOENT'));
    stat.mockRejectedValue(fsError('ENOENT'));
    realpath.mockImplementation(async (folderPath) => folderPath);
    homedir.mockReturnValue('/home/me');
  });

  afterEach(() => {
    Object.defineProperty(process, 'platform', originalPlatform);
    delete process.env.SNAP_REAL_HOME;
  });

  it('tells the window once per tick that recent collections changed', async () => {
    setRecentCollectionsWindow(mainWindow);
    recentCollections.recordOpened.mockReturnValue(true);
    recentCollections.remove.mockReturnValue(true);
    recentCollections.updatePath.mockReturnValue(true);
    recentCollections.updateName.mockReturnValue(true);

    recordRecentCollectionsOpened([{ path: '/projects/orders', name: 'Orders API' }]);
    removeRecentCollections(['/projects/users']);
    updateRecentCollectionPath('/projects/orders', '/workspace/collections/orders');
    updateRecentCollectionName('/workspace/collections/orders', 'Orders');
    await waitForBroadcast();

    expect(recentCollections.recordOpened).toHaveBeenCalledWith([{ path: '/projects/orders', name: 'Orders API' }]);
    expect(recentCollections.remove).toHaveBeenCalledWith(['/projects/users']);
    expect(recentCollections.updatePath).toHaveBeenCalledWith('/projects/orders', '/workspace/collections/orders');
    expect(recentCollections.updateName).toHaveBeenCalledWith('/workspace/collections/orders', 'Orders');
    expect(mainWindow.webContents.send.mock.calls).toEqual([['main:recent-collections-changed']]);

    recordRecentCollectionsOpened([{ path: '/projects/users' }]);
    await waitForBroadcast();

    expect(mainWindow.webContents.send).toHaveBeenCalledTimes(2);
  });

  it('tells the window nothing when nothing changed', async () => {
    setRecentCollectionsWindow(mainWindow);
    recentCollections.recordOpened.mockReturnValue(false);

    recordRecentCollectionsOpened([{ path: '/projects/orders' }]);
    await waitForBroadcast();

    expect(mainWindow.webContents.send).not.toHaveBeenCalled();
  });

  it('tells a closed window nothing', async () => {
    setRecentCollectionsWindow(mainWindow);
    mainWindow.isDestroyed.mockReturnValue(true);
    recentCollections.recordOpened.mockReturnValue(true);

    recordRecentCollectionsOpened([{ path: '/projects/orders' }]);
    await waitForBroadcast();

    expect(mainWindow.webContents.send).not.toHaveBeenCalled();
  });

  it('records a removal under the name the window sends and tells the window', async () => {
    setRecentCollectionsWindow(mainWindow);
    lstat.mockResolvedValue({ isSymbolicLink: () => false });
    recentCollections.recordRemoved.mockReturnValue(true);

    await recordRecentCollectionRemoved('/projects/orders', 'Orders API');
    await waitForBroadcast();

    expect(recentCollections.recordRemoved).toHaveBeenCalledWith([{ path: '/projects/orders', name: 'Orders API' }]);
    expect(recentCollections.recordOpened).not.toHaveBeenCalled();
    expect(mainWindow.webContents.send.mock.calls).toEqual([['main:recent-collections-changed']]);
  });

  it('records the removal of a collection whose folder is gone or on a drive that is unplugged', async () => {
    await recordRecentCollectionRemoved('/Volumes/USB/orders', 'Orders API');

    expect(recentCollections.recordRemoved).toHaveBeenCalledWith([{ path: '/Volumes/USB/orders', name: 'Orders API' }]);
  });

  it('records nothing for a collection opened through a link, even one whose folder is gone', async () => {
    lstat.mockResolvedValue({ isSymbolicLink: () => true });

    await recordRecentCollectionRemoved('/projects/orders-link', 'Orders API');

    expect(recentCollections.recordRemoved).not.toHaveBeenCalled();
  });

  describe('openCollectionFromRecentMenu', () => {
    const watcher = {};

    it('opens the collection and records it in Recents', async () => {
      openCollection.mockResolvedValue({ opened: true, name: 'Orders API' });
      isDirectory.mockReturnValue(true);

      await openCollectionFromRecentMenu(mainWindow, watcher, '/projects/orders');

      expect(openCollection).toHaveBeenCalledWith(mainWindow, watcher, '/projects/orders');
      expect(recentCollections.recordOpened).toHaveBeenCalledWith([{ path: '/projects/orders', name: 'Orders API' }]);
    });

    it('opens a link to a collection folder without recording the link', async () => {
      openCollection.mockResolvedValue({ opened: true, name: 'Orders API' });
      isDirectory.mockReturnValue(false);

      await openCollectionFromRecentMenu(mainWindow, watcher, '/projects/orders-link');

      expect(recentCollections.recordOpened).not.toHaveBeenCalled();
    });

    it('records nothing and keeps a collection whose config is still there but cannot be opened', async () => {
      openCollection.mockResolvedValue({ opened: false });
      lstat.mockResolvedValue({ isDirectory: () => true });

      await openCollectionFromRecentMenu(mainWindow, watcher, '/projects/orders');

      expect(recentCollections.recordOpened).not.toHaveBeenCalled();
      expect(recentCollections.remove).toHaveBeenCalledWith([]);
    });

    it('forgets a folder that no longer holds a collection', async () => {
      openCollection.mockResolvedValue({ opened: false });
      lstat.mockImplementation(async (filePath) => {
        if (filePath === '/projects/notes') {
          return { isDirectory: () => true };
        }
        throw fsError('ENOENT');
      });

      await openCollectionFromRecentMenu(mainWindow, watcher, '/projects/notes');

      expect(recentCollections.recordOpened).not.toHaveBeenCalled();
      expect(recentCollections.remove).toHaveBeenCalledWith(['/projects/notes']);
    });

    it('forgets a collection whose folder is gone', async () => {
      onPlatform('linux');
      openCollection.mockResolvedValue({ opened: false });

      await openCollectionFromRecentMenu(mainWindow, watcher, '/home/me/orders');

      expect(recentCollections.remove).toHaveBeenCalledWith(['/home/me/orders']);
    });
  });

  it.each([
    ['win32', 'D:\\work\\orders', 'D:\\'],
    ['win32', '\\\\server\\share\\orders', '\\\\server\\share\\'],
    ['darwin', '/Volumes/USB Drive/orders', '/Volumes/USB Drive'],
    ['darwin', '/Users/me/orders', '/Users/me'],
    ['linux', '/run/user/1000/gvfs/smb-share:server=nas,share=team/apis/orders', '/run/user/1000/gvfs/smb-share:server=nas,share=team'],
    ['linux', '/home/me/orders', '/home/me'],
    ['linux', '/home/me/projects/orders', '/home/me'],
    ['freebsd', '/usr/home/me/orders', '/usr/home/me']
  ])('on %s checks %s at %s', async (platform, collectionPath, volumeRoot) => {
    onPlatform(platform);

    await expect(isVolumeReachable(collectionPath)).resolves.toBe(true);
    expect(readdir).toHaveBeenCalledWith(volumeRoot);
  });

  it.each([
    ['an empty root, as an unplugged drive leaves its mount point, as unreachable', [], false],
    ['a root that lists entries as reachable', ['orders'], true]
  ])('reports a volume with %s', async (_label, entries, isReachable) => {
    onPlatform('darwin');
    readdir.mockResolvedValue(entries);

    await expect(isVolumeReachable('/Volumes/USB/orders')).resolves.toBe(isReachable);
    expect(readdir).toHaveBeenCalledWith('/Volumes/USB');
  });

  it.each([
    ['a drive mounted for a user under /media', '/media/me/USB/orders', { '/media': 1, '/media/me': 1, '/media/me/USB': 2 }],
    ['a drive mounted straight under /media', '/media/data/orders', { '/media': 1, '/media/data': 2 }],
    ['a drive mounted for a user under /run/media', '/run/media/me/USB/orders', { '/run/media': 1, '/run/media/me': 1, '/run/media/me/USB': 2 }],
    ['a drive mounted under /mnt', '/mnt/data/orders', { '/mnt': 1, '/mnt/data': 2 }],
    ['a share mounted deeper under /mnt', '/mnt/nas/projects/orders', { '/mnt': 1, '/mnt/nas': 1, '/mnt/nas/projects': 2 }],
    ['a folder inside a share mounted under /mnt', '/mnt/nas/projects/orders', { '/mnt': 1, '/mnt/nas': 2, '/mnt/nas/projects': 2 }]
  ])('on linux reports %s as reachable', async (_label, collectionPath, devices) => {
    onPlatform('linux');
    onFolders(devices);

    await expect(isVolumeReachable(collectionPath)).resolves.toBe(true);
  });

  it.each([
    ['an unplugged drive whose mount point is gone', '/media/me/USB/orders', { '/media': 1, '/media/me': 1 }],
    ['an unmounted drive under /media', '/media/data/orders', { '/media': 1, '/media/data': 1 }],
    ['an unmounted share deeper under /mnt', '/mnt/nas/projects/orders', { '/mnt': 1, '/mnt/nas': 1, '/mnt/nas/projects': 1 }]
  ])('on linux reports %s as unreachable', async (_label, collectionPath, devices) => {
    onPlatform('linux');
    onFolders(devices);

    await expect(isVolumeReachable(collectionPath)).resolves.toBe(false);
  });

  it('reports a volume whose root cannot be read as unreachable', async () => {
    onPlatform('darwin');
    readdir.mockRejectedValue(fsError('ENOENT'));

    await expect(isVolumeReachable('/Volumes/USB Drive/orders')).resolves.toBe(false);
  });

  it('reports a path it cannot parse as unreachable instead of throwing', async () => {
    onPlatform('win32');

    await expect(isVolumeReachable(42)).resolves.toBe(false);
  });

  it('forgets a missing folder on a present volume and keeps one on a missing volume', async () => {
    onPlatform('darwin');
    readdir.mockImplementation(async (volumeRoot) => {
      if (volumeRoot === '/Volumes/USB Drive') {
        throw fsError('ENOENT');
      }
      return ['Users'];
    });

    await removeGoneRecentCollections(['/Users/me/deleted', '/Volumes/USB Drive/orders']);

    expect(recentCollections.remove).toHaveBeenCalledWith(['/Users/me/deleted']);
  });

  it('keeps a collection on a mount point outside the known folders while it is unmounted', async () => {
    onPlatform('linux');
    readdir.mockImplementation(async (folderPath) => (folderPath === '/srv/apis' ? [] : ['srv']));

    await removeGoneRecentCollections(['/srv/apis/orders']);

    expect(recentCollections.remove).toHaveBeenCalledWith([]);
  });

  it('judges a missing folder by the nearest folder above it that still exists', async () => {
    onPlatform('linux');
    readdir.mockImplementation(async (folderPath) => {
      if (folderPath === '/srv/old-project') {
        throw fsError('ENOENT');
      }
      return ['notes'];
    });

    await removeGoneRecentCollections(['/srv/old-project/api']);

    expect(readdir).toHaveBeenCalledWith('/srv');
    expect(recentCollections.remove).toHaveBeenCalledWith(['/srv/old-project/api']);
  });

  it('forgets a collection deleted from a folder in the home folder that it leaves empty', async () => {
    onPlatform('linux');
    readdir.mockImplementation(async (folderPath) => (folderPath === '/home/me/bruno-collections' ? [] : ['bruno-collections']));

    await removeGoneRecentCollections(['/home/me/bruno-collections/orders']);

    expect(recentCollections.remove).toHaveBeenCalledWith(['/home/me/bruno-collections/orders']);
  });

  it('judges a collection in the home folder by the real home folder of a snap install', async () => {
    onPlatform('linux');
    process.env.SNAP_REAL_HOME = '/home/me';
    homedir.mockReturnValue('/home/me/snap/bruno/123');
    readdir.mockImplementation(async (folderPath) => (folderPath === '/home/me/bruno-collections' ? [] : ['bruno-collections']));

    await removeGoneRecentCollections(['/home/me/bruno-collections/orders']);

    expect(recentCollections.remove).toHaveBeenCalledWith(['/home/me/bruno-collections/orders']);
  });

  it('judges a missing folder by the nearest folder above it when the home folder cannot be found', async () => {
    onPlatform('linux');
    homedir.mockImplementation(() => {
      throw new Error('no home folder');
    });

    await removeGoneRecentCollections(['/srv/old-project/api']);

    expect(recentCollections.remove).toHaveBeenCalledWith(['/srv/old-project/api']);
  });

  it('keeps a collection reached through a link in the home folder while the share it points at is unmounted', async () => {
    onPlatform('linux');
    onFolders({ '/home': 1, '/home/me': 1, '/mnt': 1, '/mnt/nas': 1 }, { '/home/me/nas': '/mnt/nas' });

    await removeGoneRecentCollections(['/home/me/nas/orders']);

    expect(recentCollections.remove).toHaveBeenCalledWith([]);
  });

  it('keeps a collection behind a link to a drive that is unplugged', async () => {
    onPlatform('linux');
    lstat.mockImplementation(async (filePath) => {
      if (filePath === '/home/me/Projects') {
        return { isSymbolicLink: () => true, isDirectory: () => false };
      }
      throw fsError('ENOENT');
    });

    await removeGoneRecentCollections(['/home/me/Projects/orders', '/home/me/Projects/team/orders']);

    expect(recentCollections.remove).toHaveBeenCalledWith([]);
  });

  it('forgets a collection deleted behind a link whose drive is connected', async () => {
    onPlatform('linux');
    lstat.mockImplementation(async (filePath) => {
      if (filePath === '/home/me/Projects') {
        return { isSymbolicLink: () => true, isDirectory: () => false };
      }
      throw fsError('ENOENT');
    });
    stat.mockResolvedValue({ isDirectory: () => true });
    readdir.mockResolvedValue(['billing']);

    await removeGoneRecentCollections(['/home/me/Projects/orders']);

    expect(recentCollections.remove).toHaveBeenCalledWith(['/home/me/Projects/orders']);
  });

  it('forgets a folder whose path now runs through a file', async () => {
    onPlatform('darwin');
    lstat.mockRejectedValue(fsError('ENOTDIR'));
    readdir.mockImplementation(async (folderPath) => {
      if (folderPath === '/Users/me/notes.txt') {
        throw fsError('ENOTDIR');
      }
      return ['notes.txt'];
    });

    await removeGoneRecentCollections(['/Users/me/notes.txt/orders']);

    expect(recentCollections.remove).toHaveBeenCalledWith(['/Users/me/notes.txt/orders']);
  });

  it.each(['EACCES', 'EPERM'])('keeps a folder it is not allowed to look at (%s), as it may still be there', async (code) => {
    onPlatform('darwin');
    lstat.mockRejectedValue(fsError(code));

    await removeGoneRecentCollections(['/Users/me/Documents/orders']);

    expect(recentCollections.remove).toHaveBeenCalledWith([]);
  });

  it('keeps a folder that still holds a collection config', async () => {
    onPlatform('darwin');
    lstat.mockResolvedValue({ isDirectory: () => true });

    await removeGoneRecentCollections(['/Users/me/orders']);

    expect(recentCollections.remove).toHaveBeenCalledWith([]);
  });

  describe('a folder that is still there', () => {
    const folderPath = '/Users/me/orders';
    const lstatWithConfigs = (configErrors) => async (filePath) => {
      if (filePath === folderPath) {
        return { isDirectory: () => true };
      }
      const code = configErrors[path.basename(filePath)];
      if (code) {
        throw fsError(code);
      }
      return { isDirectory: () => false };
    };

    beforeEach(() => {
      onPlatform('darwin');
    });

    it('is forgotten when it has neither opencollection.yml nor bruno.json', async () => {
      lstat.mockImplementation(lstatWithConfigs({ 'opencollection.yml': 'ENOENT', 'bruno.json': 'ENOENT' }));

      await removeGoneRecentCollections([folderPath]);

      expect(recentCollections.remove).toHaveBeenCalledWith([folderPath]);
    });

    it.each([
      ['only opencollection.yml', { 'bruno.json': 'ENOENT' }],
      ['only bruno.json', { 'opencollection.yml': 'ENOENT' }]
    ])('is kept when it has %s', async (_label, configErrors) => {
      lstat.mockImplementation(lstatWithConfigs(configErrors));

      await removeGoneRecentCollections([folderPath]);

      expect(recentCollections.remove).toHaveBeenCalledWith([]);
    });

    it('is kept when its config files cannot be checked', async () => {
      lstat.mockImplementation(lstatWithConfigs({ 'opencollection.yml': 'EACCES', 'bruno.json': 'EACCES' }));

      await removeGoneRecentCollections([folderPath]);

      expect(recentCollections.remove).toHaveBeenCalledWith([]);
    });
  });

  it('forgets a path that now holds a file or a link, which an open never accepts', async () => {
    onPlatform('darwin');
    lstat.mockResolvedValue({ isDirectory: () => false });

    await removeGoneRecentCollections(['/Users/me/orders']);

    expect(recentCollections.remove).toHaveBeenCalledWith(['/Users/me/orders']);
  });

  describe('removeDeletedAndListRecentCollections', () => {
    const recentRow = (collectionPath, openedAt) => ({ path: collectionPath, name: path.basename(collectionPath), openedAt, removedAt: null });
    const folder = { isDirectory: () => true };

    const onStat = (entries) => {
      stat.mockImplementation(async (filePath) => {
        const entry = entries[filePath];
        if (entry instanceof Error) {
          throw entry;
        }
        if (!entry) {
          throw fsError('ENOENT');
        }
        return entry;
      });
    };

    beforeEach(() => {
      onPlatform('darwin');
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    it('lists every collection and removes nothing when every folder is still there', async () => {
      const rows = [recentRow('/Users/me/orders', 2), recentRow('/Users/me/users', 1)];
      recentCollections.list.mockReturnValue(rows);
      onStat({ '/Users/me/orders': folder, '/Users/me/users': folder });

      await expect(removeDeletedAndListRecentCollections()).resolves.toEqual(rows);
      expect(recentCollections.remove).not.toHaveBeenCalled();
    });

    it.each(['ENOENT', 'ENOTDIR'])('removes a collection whose folder was deleted (%s) and leaves it out of the list', async (code) => {
      const rows = [recentRow('/Users/me/orders', 3), recentRow('/Users/me/deleted', 2), recentRow('/Users/me/users', 1)];
      recentCollections.list.mockReturnValue(rows);
      onStat({ '/Users/me/orders': folder, '/Users/me/deleted': fsError(code), '/Users/me/users': folder });

      await expect(removeDeletedAndListRecentCollections()).resolves.toEqual([rows[0], rows[2]]);
      expect(recentCollections.remove).toHaveBeenCalledWith(['/Users/me/deleted']);
    });

    it('checks folders one at a time and keeps the rows it has not checked when a check runs past 2 seconds', async () => {
      jest.useFakeTimers();
      const rows = [recentRow('/Users/me/deleted', 3), recentRow('/Volumes/Team Share/orders', 2), recentRow('/Users/me/users', 1)];
      recentCollections.list.mockReturnValue(rows);
      let answerShare;
      const shareAnswer = new Promise((resolve) => {
        answerShare = resolve;
      });
      onStat({ '/Users/me/deleted': fsError('ENOENT'), '/Volumes/Team Share/orders': shareAnswer, '/Users/me/users': folder });

      const listed = removeDeletedAndListRecentCollections();
      await jest.advanceTimersByTimeAsync(2000);

      await expect(listed).resolves.toEqual([rows[1], rows[2]]);
      expect(recentCollections.remove).toHaveBeenCalledWith(['/Users/me/deleted']);
      expect(stat).not.toHaveBeenCalledWith('/Users/me/users');

      answerShare(folder);
      await jest.advanceTimersByTimeAsync(0);
      expect(stat).not.toHaveBeenCalledWith('/Users/me/users');
    });

    it('starts no folder check while an earlier one is stuck, and checks again once it answers', async () => {
      jest.useFakeTimers();
      const share = recentRow('/Volumes/Team Share/orders', 2);
      const deleted = recentRow('/Users/me/deleted', 1);
      recentCollections.list.mockReturnValue([share, deleted]);
      let answerShare;
      const shareAnswer = new Promise((resolve) => {
        answerShare = resolve;
      });
      onStat({ '/Volumes/Team Share/orders': shareAnswer, '/Users/me/deleted': fsError('ENOENT') });

      const firstList = removeDeletedAndListRecentCollections();
      await jest.advanceTimersByTimeAsync(2000);
      await expect(firstList).resolves.toEqual([share, deleted]);

      const secondList = removeDeletedAndListRecentCollections();
      await jest.advanceTimersByTimeAsync(2000);
      await expect(secondList).resolves.toEqual([share, deleted]);
      expect(stat).toHaveBeenCalledTimes(1);
      expect(recentCollections.remove).not.toHaveBeenCalled();

      answerShare(folder);
      await jest.advanceTimersByTimeAsync(0);
      onStat({ '/Volumes/Team Share/orders': folder, '/Users/me/deleted': fsError('ENOENT') });

      await expect(removeDeletedAndListRecentCollections()).resolves.toEqual([share]);
      expect(recentCollections.remove).toHaveBeenCalledWith(['/Users/me/deleted']);
    });

    it('leaves no timer running once every folder check finishes in time', async () => {
      jest.useFakeTimers();
      const rows = [recentRow('/Users/me/orders', 2), recentRow('/Users/me/users', 1)];
      recentCollections.list.mockReturnValue(rows);
      onStat({ '/Users/me/orders': folder, '/Users/me/users': folder });

      await expect(removeDeletedAndListRecentCollections()).resolves.toEqual(rows);

      expect(jest.getTimerCount()).toBe(0);
    });

    it('removes a collection whose folder was replaced by a file', async () => {
      recentCollections.list.mockReturnValue([recentRow('/Users/me/orders', 1)]);
      onStat({ '/Users/me/orders': { isDirectory: () => false } });

      await expect(removeDeletedAndListRecentCollections()).resolves.toEqual([]);
      expect(recentCollections.remove).toHaveBeenCalledWith(['/Users/me/orders']);
    });

    it('keeps a collection whose folder is still there but no longer holds a collection, which fails only when opened', async () => {
      const rows = [recentRow('/Users/me/orders', 1)];
      recentCollections.list.mockReturnValue(rows);
      onStat({ '/Users/me/orders': folder });

      await expect(removeDeletedAndListRecentCollections()).resolves.toEqual(rows);
      expect(recentCollections.remove).not.toHaveBeenCalled();
    });

    it('keeps a collection on a drive that is unplugged', async () => {
      const rows = [recentRow('/Volumes/USB Drive/orders', 1)];
      recentCollections.list.mockReturnValue(rows);
      readdir.mockRejectedValue(fsError('ENOENT'));

      await expect(removeDeletedAndListRecentCollections()).resolves.toEqual(rows);
      expect(recentCollections.remove).not.toHaveBeenCalled();
    });

    it('keeps a link to a collection folder whose target is missing, as the target may be on a drive that is unplugged', async () => {
      const rows = [recentRow('/Users/me/orders', 1)];
      recentCollections.list.mockReturnValue(rows);
      lstat.mockImplementation(async (filePath) => {
        if (filePath === '/Users/me/orders') {
          return { isSymbolicLink: () => true, isDirectory: () => false };
        }
        throw fsError('ENOENT');
      });

      await expect(removeDeletedAndListRecentCollections()).resolves.toEqual(rows);
      expect(recentCollections.remove).not.toHaveBeenCalled();
    });

    it('removes a collection deleted behind a link whose drive is connected', async () => {
      onPlatform('linux');
      recentCollections.list.mockReturnValue([recentRow('/home/me/Projects/orders', 1)]);
      lstat.mockImplementation(async (filePath) => {
        if (filePath === '/home/me/Projects') {
          return { isSymbolicLink: () => true, isDirectory: () => false };
        }
        throw fsError('ENOENT');
      });
      onStat({ '/home/me/Projects': folder });
      readdir.mockResolvedValue(['billing']);

      await expect(removeDeletedAndListRecentCollections()).resolves.toEqual([]);
      expect(recentCollections.remove).toHaveBeenCalledWith(['/home/me/Projects/orders']);
    });

    it.each(['EACCES', 'EPERM'])('keeps a folder it is not allowed to look at (%s), as it may still be there', async (code) => {
      const rows = [recentRow('/Users/me/Documents/orders', 1)];
      recentCollections.list.mockReturnValue(rows);
      onStat({ '/Users/me/Documents/orders': fsError(code) });

      await expect(removeDeletedAndListRecentCollections()).resolves.toEqual(rows);
      expect(recentCollections.remove).not.toHaveBeenCalled();
    });

    it('tells the window nothing, as the window is already reading the list', async () => {
      setRecentCollectionsWindow(mainWindow);
      recentCollections.list.mockReturnValue([recentRow('/Users/me/deleted', 1)]);
      recentCollections.remove.mockReturnValue(true);

      await removeDeletedAndListRecentCollections();
      await waitForBroadcast();

      expect(recentCollections.remove).toHaveBeenCalledWith(['/Users/me/deleted']);
      expect(mainWindow.webContents.send).not.toHaveBeenCalled();
    });

    it('surfaces the error when the rows cannot be read', async () => {
      recentCollections.list.mockImplementation(() => {
        throw new Error('The database is unavailable, cannot run statement "list_recent_collections"');
      });

      await expect(removeDeletedAndListRecentCollections()).rejects.toThrow('The database is unavailable');
      expect(recentCollections.remove).not.toHaveBeenCalled();
    });
  });
});
