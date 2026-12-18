const mockGitEnv = jest.fn();

jest.mock('simple-git', () => jest.fn(() => {
  const git = {
    outputHandler: jest.fn(),
    clone: jest.fn((_url, _path, _options, callback) => callback(null, 'cloned')),
    env: jest.fn((env) => {
      mockGitEnv(env);
      return git;
    }),
    listRemote: jest.fn(() => Promise.resolve('ref: refs/heads/main\tHEAD\n9c1f2a3\trefs/heads/main'))
  };
  return git;
}));

const fs = require('fs');
const os = require('os');
const simpleGit = require('simple-git');
const path = require('path');
const { parseRemoteBranches, cloneGitRepository, listBranchesForRemoteUrl, listSshPrivateKeys, parseGitStatusPorcelainZ, getCollectionGitStatus } = require('./git');

const sshDirectoryFile = (name, isFile = true) => ({ name, isFile: () => isFile });

describe('parseRemoteBranches', () => {
  it('reads the branch names and the default branch out of ls-remote output', () => {
    const output = [
      'ref: refs/heads/main\tHEAD',
      '9c1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f\tHEAD',
      '9c1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f\trefs/heads/main',
      '1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b\trefs/heads/feature/branch-selector'
    ].join('\n');

    expect(parseRemoteBranches(output)).toEqual({
      branches: ['main', 'feature/branch-selector'],
      defaultBranch: 'main'
    });
  });

  it('reads output written with CRLF line endings', () => {
    const output = ['ref: refs/heads/main\tHEAD', '9c1f2a3\trefs/heads/main', '1a2b3c4\trefs/heads/develop'].join('\r\n');

    expect(parseRemoteBranches(output)).toEqual({
      branches: ['main', 'develop'],
      defaultBranch: 'main'
    });
  });

  it('reports no default branch when the remote sends no symref line', () => {
    const output = ['9c1f2a3\trefs/heads/main', '1a2b3c4\trefs/heads/develop'].join('\n');

    expect(parseRemoteBranches(output)).toEqual({
      branches: ['main', 'develop'],
      defaultBranch: null
    });
  });

  it('ignores refs that are not branches', () => {
    const output = ['9c1f2a3\trefs/heads/main', '1a2b3c4\trefs/tags/v1.0.0', '2b3c4d5\trefs/pull/12/head'].join('\n');

    expect(parseRemoteBranches(output).branches).toEqual(['main']);
  });

  it('returns an empty listing for empty output', () => {
    expect(parseRemoteBranches('')).toEqual({ branches: [], defaultBranch: null });
    expect(parseRemoteBranches(undefined)).toEqual({ branches: [], defaultBranch: null });
  });
});

describe('cloneGitRepository', () => {
  const win = { webContents: { send: jest.fn() } };

  it('enables core.longpaths so deeply nested files can be checked out on Windows', async () => {
    await cloneGitRepository(win, { url: 'https://example.com/repo.git', path: '/collections/repo', processUid: 'p1' });

    expect(simpleGit).toHaveBeenCalledWith({ baseDir: '/collections/repo', config: ['core.longpaths=true'] });
  });

  describe('with an SSH key', () => {
    beforeEach(() => {
      simpleGit.mockClear();
      jest.spyOn(os, 'homedir').mockReturnValue('/home/user');
      jest.spyOn(fs.promises, 'readdir').mockResolvedValue([sshDirectoryFile('id_ed25519'), sshDirectoryFile('id_ed25519.pub')]);
    });

    afterEach(() => jest.restoreAllMocks());

    it('pins the chosen key through core.sshCommand, quoting the key path', async () => {
      await cloneGitRepository(win, {
        url: 'git@github.com:org/repo.git',
        path: '/collections/ssh-repo',
        processUid: 'p2',
        sshKeyName: 'id_ed25519'
      });

      const [, , cloneOptions] = simpleGit.mock.results[0].value.clone.mock.calls[0];
      expect(cloneOptions).toEqual([
        '--progress',
        '--config',
        'core.sshCommand=ssh -i \'/home/user/.ssh/id_ed25519\' -o IdentitiesOnly=yes'
      ]);
    });

    it('rejects a key name that is not one of the discovered keys', async () => {
      await expect(cloneGitRepository(win, {
        url: 'git@github.com:org/repo.git',
        path: '/collections/other-repo',
        processUid: 'p3',
        sshKeyName: '../../etc/passwd'
      })).rejects.toThrow('SSH key "../../etc/passwd" was not found');
    });
  });
});

describe('listSshPrivateKeys', () => {
  afterEach(() => jest.restoreAllMocks());

  it('lists the private keys that have a matching public key, sorted by name', async () => {
    jest.spyOn(fs.promises, 'readdir').mockResolvedValue([
      sshDirectoryFile('id_rsa'),
      sshDirectoryFile('id_rsa.pub'),
      sshDirectoryFile('id_ed25519.pub'),
      sshDirectoryFile('id_ed25519'),
      sshDirectoryFile('known_hosts'),
      sshDirectoryFile('config'),
      sshDirectoryFile('orphan.pub'),
      sshDirectoryFile('work key'),
      sshDirectoryFile('work key.pub'),
      sshDirectoryFile('sockets', false)
    ]);

    await expect(listSshPrivateKeys()).resolves.toEqual(['id_ed25519', 'id_rsa']);
  });

  it('returns no keys when the ssh directory cannot be read', async () => {
    jest.spyOn(fs.promises, 'readdir').mockRejectedValue(Object.assign(new Error('missing'), { code: 'ENOENT' }));

    await expect(listSshPrivateKeys()).resolves.toEqual([]);
  });
});

describe('listBranchesForRemoteUrl', () => {
  it('lists branches without terminal or credential manager sign-in prompts', async () => {
    mockGitEnv.mockClear();

    expect(await listBranchesForRemoteUrl({ url: 'https://github.com/org/repo.git' })).toEqual({ branches: ['main'], defaultBranch: 'main' });
    expect(mockGitEnv).toHaveBeenCalledWith(expect.objectContaining({ GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' }));
  });
});

describe('parseGitStatusPorcelainZ', () => {
  it('maps porcelain codes to sidebar statuses and skips rename sources', () => {
    const output = [
      ' M api/users.bru',
      'M  api/staged.bru',
      '?? api/new.bru',
      'A  api/added.bru',
      ' D api/gone.bru',
      'R  api/renamed.bru',
      'api/old-name.bru',
      'UU api/conflict.bru',
      ''
    ].join('\0');

    expect(parseGitStatusPorcelainZ(output)).toEqual([
      { path: 'api/users.bru', status: 'modified' },
      { path: 'api/staged.bru', status: 'modified' },
      { path: 'api/new.bru', status: 'added' },
      { path: 'api/added.bru', status: 'added' },
      { path: 'api/gone.bru', status: 'removed' },
      { path: 'api/renamed.bru', status: 'added' },
      { path: 'api/conflict.bru', status: 'conflicted' }
    ]);
  });

  it('skips the source path of a worktree rename', () => {
    expect(parseGitStatusPorcelainZ(' R api/new.bru\0api/users.bru\0')).toEqual([
      { path: 'api/new.bru', status: 'added' }
    ]);
  });

  it('keeps paths with spaces and quotes as-is', () => {
    expect(parseGitStatusPorcelainZ(' M my "quoted" request.bru\0')).toEqual([
      { path: 'my "quoted" request.bru', status: 'modified' }
    ]);
  });
});

describe('getCollectionGitStatus', () => {
  const mockGitWith = (git) => simpleGit.mockImplementationOnce(() => git);

  it('returns absolute paths resolved from the collection, not the repo root', async () => {
    const collectionPath = path.join(os.tmpdir(), 'repo', 'collections', 'api');
    mockGitWith({
      revparse: jest.fn().mockResolvedValue('collections/api/\n'),
      raw: jest.fn().mockResolvedValue(' M collections/api/users.bru\0?? collections/api/auth/login.bru\0')
    });

    expect(await getCollectionGitStatus(collectionPath)).toEqual({
      [path.join(collectionPath, 'users.bru')]: 'modified',
      [path.join(collectionPath, 'auth', 'login.bru')]: 'added'
    });
  });

  it('returns null outside a git repo', async () => {
    mockGitWith({
      revparse: jest.fn().mockRejectedValue(new Error('fatal: not a git repository')),
      raw: jest.fn()
    });

    expect(await getCollectionGitStatus(path.join(os.tmpdir(), 'not-a-repo'))).toBeNull();
  });

  it('rejects a relative path without running git', async () => {
    expect(await getCollectionGitStatus('relative/path')).toBeNull();
  });
});
