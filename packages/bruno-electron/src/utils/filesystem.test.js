const {
  sanitizeName,
  nextSuffixedName,
  isWSLPath,
  normalizeWSLPath,
  normalizeAndResolvePath,
  isLargeFile,
  moveCollectionDirectory,
  isEnvironmentFilePath,
  restrictEnvironmentFilePermissions,
  restrictEnvironmentFilePermissionsRecursive,
  safeWriteFile,
  safeWriteFileSync,
  ENVIRONMENT_FILE_MODE
} = require('./filesystem.js');
const fs = require('fs-extra');
const os = require('os');
const path = require('path');

// chmod/file-mode bits are a POSIX concept; skip permission assertions on Windows
// instead of asserting behavior that platform doesn't have.
const testOnPosix = process.platform === 'win32' ? test.skip : test;
const modeOf = (filePath) => fs.statSync(filePath).mode & 0o777;

// `fs.writeFile`'s `mode` option is ANDed with the process umask, so a fixture
// written with `{ mode: 0o644 }` can silently land at a stricter mode on a system
// with a tighter umask (e.g. 0o077 yields 0o600) — chmod afterward to pin the exact
// mode a test's premise depends on, regardless of the umask it happens to run under.
const writeFixture = async (filePath, content, mode) => {
  await fs.writeFile(filePath, content);
  fs.chmodSync(filePath, mode);
};

describe('sanitizeName', () => {
  it('should replace invalid characters with hyphens', () => {
    expect(sanitizeName(
      'valid<>:"/\|?*\x00\x01\x02\x03\x04\x05\x06\x07\x08\x09\x0A\x0B\x0C\x0D\x0E\x0F\x10\x11\x12\x13\x14\x15\x16\x17\x18\x19\x1A\x1B\x1C\x1D\x1E\x1F'
    )).toEqual('valid----------------------------------------');

    expect(sanitizeName(
      '<>:"/\|?*\x00\x01\x02\x03\x04\x05\x06\x07\x08\x09\x0A\x0B\x0C\x0D\x0E\x0F\x10\x11\x12\x13\x14\x15\x16\x17\x18\x19\x1A\x1B\x1C\x1D\x1E\x1Fvalid<>:"/\|?*\x00\x01\x02\x03\x04\x05\x06\x07\x08\x09\x0A\x0B\x0C\x0D\x0E\x0F\x10\x11\x12\x13\x14\x15\x16\x17\x18\x19\x1A\x1B\x1C\x1D\x1E\x1F'
    )).toEqual('valid----------------------------------------');
  });

  it('should not modify valid directory names', () => {
    const input = 'my-directory';
    expect(sanitizeName(input)).toEqual(input);
  });

  it('should replace multiple invalid characters with a single hyphen', () => {
    const input = 'my<>invalid?directory';
    const expectedOutput = 'my--invalid-directory';
    expect(sanitizeName(input)).toEqual(expectedOutput);
  });

  it('should handle names with slashes', () => {
    const input = 'my/invalid/directory';
    const expectedOutput = 'my-invalid-directory';
    expect(sanitizeName(input)).toEqual(expectedOutput);
  });
});

describe('nextSuffixedName', () => {
  it('omits the suffix for n === 0', () => {
    expect(nextSuffixedName('login', 'bru', 0)).toBe('login.bru');
  });

  it('appends the counter before the extension', () => {
    expect(nextSuffixedName('login', 'bru', 2)).toBe('login 2.bru');
  });

  it('handles folders (no extension)', () => {
    expect(nextSuffixedName('My Folder', '', 0)).toBe('My Folder');
    expect(nextSuffixedName('My Folder', '', 1)).toBe('My Folder 1');
  });
});

describe('isLargeFile', () => {
  let existsSyncSpy;
  let lstatSyncSpy;
  let statSyncSpy;

  beforeEach(() => {
    existsSyncSpy = jest.spyOn(fs, 'existsSync');
    lstatSyncSpy = jest.spyOn(fs, 'lstatSync');
    statSyncSpy = jest.spyOn(fs, 'statSync');
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('should return false when file size is below default threshold (10MB)', () => {
    existsSyncSpy.mockReturnValue(true);
    lstatSyncSpy.mockReturnValue({ isFile: () => true });
    statSyncSpy.mockReturnValue({ size: 5 * 1024 * 1024 }); // 5MB

    expect(isLargeFile('/path/small.bin')).toBe(false);
  });

  it('should return true when file size is above default threshold (10MB)', () => {
    existsSyncSpy.mockReturnValue(true);
    lstatSyncSpy.mockReturnValue({ isFile: () => true });
    statSyncSpy.mockReturnValue({ size: 15 * 1024 * 1024 }); // 15MB

    expect(isLargeFile('/path/large.bin')).toBe(true);
  });

  it('should respect custom threshold (args true or false)', () => {
    existsSyncSpy.mockReturnValue(true);
    lstatSyncSpy.mockReturnValue({ isFile: () => true });
    statSyncSpy.mockReturnValue({ size: 50 });

    expect(isLargeFile('/path/file.bin', 100)).toBe(false); // 50 < 100
    expect(isLargeFile('/path/file.bin', 10)).toBe(true); // 50 > 10
  });

  it('should throw on invalid values (not a file)', () => {
    existsSyncSpy.mockReturnValue(false);
    lstatSyncSpy.mockReturnValue({ isFile: () => false });

    expect(() => isLargeFile('/path/not-a-file.bin')).toThrow('File /path/not-a-file.bin is not a file');
  });
});

describe('WSL Path Utilities', () => {
  describe('isWSLPath', () => {
    it('should identify WSL paths starting with double backslash', () => {
      expect(isWSLPath('\\\\wsl.localhost\\Ubuntu\\home\\user')).toBe(true);
    });

    it('should identify WSL paths starting with double forward slash', () => {
      expect(isWSLPath('//wsl.localhost/Ubuntu/home/user')).toBe(true);
    });

    it('should identify WSL paths starting with /wsl.localhost/', () => {
      expect(isWSLPath('/wsl.localhost/Ubuntu/home/user')).toBe(true);
    });

    it('should identify WSL paths starting with \\wsl.localhost', () => {
      expect(isWSLPath('\\wsl.localhost\\Ubuntu\\home\\user')).toBe(true);
    });

    it('should return false for non-WSL paths', () => {
      expect(isWSLPath('C:\\Users\\user\\Documents')).toBe(false);
      expect(isWSLPath('/home/user/documents')).toBe(false);
      expect(isWSLPath('relative/path')).toBe(false);
    });
  });

  describe('normalizeWSLPath', () => {
    it('should convert forward slash WSL paths to backslash format', () => {
      const input = '/wsl.localhost/Ubuntu/home/user/file.txt';
      const expected = '\\\\wsl.localhost\\Ubuntu\\home\\user\\file.txt';
      expect(normalizeWSLPath(input)).toBe(expected);
    });

    it('should handle paths already in backslash format', () => {
      const input = '\\\\wsl.localhost\\Ubuntu\\home\\user\\file.txt';
      expect(normalizeWSLPath(input)).toBe(input);
    });

    it('should convert mixed slash formats to backslash format', () => {
      const input = '/wsl.localhost\\Ubuntu/home\\user/file.txt';
      const expected = '\\\\wsl.localhost\\Ubuntu\\home\\user\\file.txt';
      expect(normalizeWSLPath(input)).toBe(expected);
    });
  });

  describe('normalizeAndResolvePath with WSL paths', () => {
    it('should normalize WSL paths', () => {
      const input = '/wsl.localhost/Ubuntu/home/user/file.txt';
      const expected = '\\\\wsl.localhost\\Ubuntu\\home\\user\\file.txt';
      expect(normalizeAndResolvePath(input)).toBe(expected);
    });

    it('should handle already normalized WSL paths', () => {
      const input = '\\\\wsl.localhost\\Ubuntu\\home\\user\\file.txt';
      expect(normalizeAndResolvePath(input)).toBe(input);
    });
  });
});

describe('moveCollectionDirectory', () => {
  let workDir;

  beforeEach(async () => {
    workDir = await fs.mkdtemp(path.join(os.tmpdir(), 'bruno-move-test-'));
  });

  afterEach(async () => {
    await fs.remove(workDir);
  });

  it('moves a collection directory with its nested contents to a new location', async () => {
    const source = path.join(workDir, 'source-collection');
    const destination = path.join(workDir, 'collections', 'source-collection');
    await fs.ensureDir(path.join(source, 'folder'));
    await fs.writeFile(path.join(source, 'bruno.json'), '{"name":"test"}');
    await fs.writeFile(path.join(source, 'folder', 'request.bru'), 'meta {}');

    await moveCollectionDirectory(source, destination);

    expect(fs.existsSync(source)).toBe(false);
    expect(fs.readFileSync(path.join(destination, 'bruno.json'), 'utf8')).toBe('{"name":"test"}');
    expect(fs.readFileSync(path.join(destination, 'folder', 'request.bru'), 'utf8')).toBe('meta {}');
  });

  it('throws and leaves the source intact when the destination already exists', async () => {
    const source = path.join(workDir, 'source-collection');
    const destination = path.join(workDir, 'existing-collection');
    await fs.ensureDir(source);
    await fs.writeFile(path.join(source, 'bruno.json'), '{"name":"test"}');
    await fs.ensureDir(destination);

    await expect(moveCollectionDirectory(source, destination)).rejects.toThrow();

    // source must remain untouched so the caller can safely retry / roll back
    expect(fs.existsSync(path.join(source, 'bruno.json'))).toBe(true);
  });

  testOnPosix('restricts a moved collection\'s environment files, which never pass through safeWriteFile', async () => {
    const source = path.join(workDir, 'source-collection');
    const destination = path.join(workDir, 'collections', 'source-collection');
    const envDir = path.join(source, 'environments');
    await fs.ensureDir(envDir);
    // A move preserves the source's mode — simulate a pre-existing insecure file.
    await writeFixture(path.join(envDir, 'prod.bru'), 'vars { apiKey: secret }', 0o644);

    await moveCollectionDirectory(source, destination);

    expect(modeOf(path.join(destination, 'environments', 'prod.bru'))).toBe(ENVIRONMENT_FILE_MODE);
  });
});

// usebruno/bruno#2016: environment files hold credentials and were being created
// world-readable (644) on *nix/macOS. Detection is by location (a .bru/.yml file
// directly inside a directory named "environments"), not by a flag callers must
// remember to pass, so every write path (create/save/rename/import/...) is covered.
describe('isEnvironmentFilePath', () => {
  it('matches a collection environment file (.bru)', () => {
    expect(isEnvironmentFilePath('/collections/acme/environments/prod.bru')).toBe(true);
  });

  it('matches a workspace/global environment file (.yml)', () => {
    expect(isEnvironmentFilePath('/workspace/environments/staging.yml')).toBe(true);
  });

  it('is case-insensitive on the extension', () => {
    expect(isEnvironmentFilePath('/workspace/environments/staging.YML')).toBe(true);
  });

  it('does not match a request file sitting next to the environments folder', () => {
    expect(isEnvironmentFilePath('/collections/acme/login.bru')).toBe(false);
  });

  it('does not match a file of the right extension in an unrelated folder', () => {
    expect(isEnvironmentFilePath('/collections/acme/requests/login.bru')).toBe(false);
  });

  it('does not match a non-.bru/.yml file inside an environments folder', () => {
    expect(isEnvironmentFilePath('/collections/acme/environments/notes.txt')).toBe(false);
  });

  it('does not match a file nested in a subfolder of environments', () => {
    expect(isEnvironmentFilePath('/collections/acme/environments/archived/prod.bru')).toBe(false);
  });
});

describe('restrictEnvironmentFilePermissions', () => {
  let workDir;

  beforeEach(async () => {
    workDir = await fs.mkdtemp(path.join(os.tmpdir(), 'bruno-env-perms-test-'));
  });

  afterEach(async () => {
    await fs.remove(workDir);
  });

  testOnPosix('restricts an environment file to owner-only read/write, even if it was created more permissively', async () => {
    const envDir = path.join(workDir, 'environments');
    await fs.ensureDir(envDir);
    const envFile = path.join(envDir, 'prod.bru');
    await writeFixture(envFile, 'vars {}', 0o644);

    restrictEnvironmentFilePermissions(envFile);

    expect(modeOf(envFile)).toBe(ENVIRONMENT_FILE_MODE);
  });

  testOnPosix('leaves a non-environment file untouched', async () => {
    const requestFile = path.join(workDir, 'login.bru');
    await writeFixture(requestFile, 'meta {}', 0o644);

    restrictEnvironmentFilePermissions(requestFile);

    expect(modeOf(requestFile)).toBe(0o644);
  });

  test('does not touch permissions on Windows even for an environment file', async () => {
    const envDir = path.join(workDir, 'environments');
    await fs.ensureDir(envDir);
    const envFile = path.join(envDir, 'prod.bru');
    await writeFixture(envFile, 'vars {}', 0o644);

    const platformSpy = jest.spyOn(os, 'platform').mockReturnValue('win32');
    try {
      restrictEnvironmentFilePermissions(envFile);
    } finally {
      platformSpy.mockRestore();
    }

    if (process.platform !== 'win32') {
      expect(modeOf(envFile)).toBe(0o644);
    }
  });

  it('swallows the error instead of throwing when the file does not exist', () => {
    const missing = path.join(workDir, 'environments', 'missing.bru');
    expect(() => restrictEnvironmentFilePermissions(missing)).not.toThrow();
  });

  testOnPosix('does not chmod through a symlink — the link target keeps its own permissions', async () => {
    const envDir = path.join(workDir, 'environments');
    await fs.ensureDir(envDir);
    const target = path.join(workDir, 'outside-the-collection.txt');
    await writeFixture(target, 'not an environment file', 0o644);
    const envFile = path.join(envDir, 'linked.bru');
    fs.symlinkSync(target, envFile);

    restrictEnvironmentFilePermissions(envFile);

    expect(modeOf(target)).toBe(0o644);
  });

  testOnPosix('does not chmod through a dangling symlink either, even though its target does not exist yet', async () => {
    // A dangling symlink is the shape a crafted one actually takes: nothing to chmod
    // exists until the write creates it. `isSymbolicLink`'s existsSync-gated check
    // would follow the link, find no target, and misreport "not a symlink" — this
    // must detect the link itself regardless of whether its target exists.
    const envDir = path.join(workDir, 'environments');
    await fs.ensureDir(envDir);
    const target = path.join(workDir, 'outside-the-collection.txt');
    const envFile = path.join(envDir, 'dangling.bru');
    fs.symlinkSync(target, envFile);
    expect(fs.existsSync(target)).toBe(false);

    safeWriteFileSync(envFile, 'vars { apiKey: secret }');

    expect(fs.existsSync(target)).toBe(true);
    // Compare against a plain write with no mode option, rather than assuming the
    // OS-default mode differs from ENVIRONMENT_FILE_MODE — under a tight process
    // umask (e.g. 0o077) a plain write already lands at 0o600 on its own, which
    // would make that a false assumption rather than evidence this code chmod'd it.
    const control = path.join(workDir, 'control.txt');
    fs.writeFileSync(control, 'control');
    expect(modeOf(target)).toBe(modeOf(control));
  });
});

describe('safeWriteFileSync / safeWriteFile and environment permissions', () => {
  let workDir;

  beforeEach(async () => {
    workDir = await fs.mkdtemp(path.join(os.tmpdir(), 'bruno-env-write-test-'));
  });

  afterEach(async () => {
    await fs.remove(workDir);
  });

  testOnPosix('safeWriteFileSync restricts a newly created environment file to 600', async () => {
    // Unlike safeWriteFile (fs-extra's outputFileSync), safeWriteFileSync does not
    // create missing parent directories; real call sites create `environments/`
    // themselves before writing into it (see collection-import.js).
    const envDir = path.join(workDir, 'environments');
    await fs.ensureDir(envDir);
    const envFile = path.join(envDir, 'prod.bru');

    safeWriteFileSync(envFile, 'vars {\n  apiKey: secret\n}');

    expect(fs.readFileSync(envFile, 'utf8')).toBe('vars {\n  apiKey: secret\n}');
    expect(modeOf(envFile)).toBe(ENVIRONMENT_FILE_MODE);
  });

  testOnPosix('safeWriteFile (async) restricts a newly created environment file to 600', async () => {
    const envFile = path.join(workDir, 'environments', 'staging.yml');

    await safeWriteFile(envFile, 'vars:\n  apiKey: secret\n');

    expect(fs.readFileSync(envFile, 'utf8')).toBe('vars:\n  apiKey: secret\n');
    expect(modeOf(envFile)).toBe(ENVIRONMENT_FILE_MODE);
  });

  testOnPosix('a regular request file written next to an environments folder is not restricted to 600', async () => {
    const requestFile = path.join(workDir, 'login.bru');

    safeWriteFileSync(requestFile, 'meta {}');

    // Same reasoning as the dangling-symlink test above: compare against a plain
    // write rather than assuming the OS-default mode isn't already 0o600 under
    // whatever umask this happens to run under.
    const control = path.join(workDir, 'control.txt');
    fs.writeFileSync(control, 'control');
    expect(modeOf(requestFile)).toBe(modeOf(control));
  });

  testOnPosix('re-writing a pre-existing, overly permissive environment file self-heals it to 600', async () => {
    const envDir = path.join(workDir, 'environments');
    await fs.ensureDir(envDir);
    const envFile = path.join(envDir, 'legacy.bru');
    // Simulates a file left over from before environment files were restricted.
    await writeFixture(envFile, 'vars {}', 0o644);
    expect(modeOf(envFile)).toBe(0o644);

    await safeWriteFile(envFile, 'vars {\n  apiKey: rotated\n}');

    expect(modeOf(envFile)).toBe(ENVIRONMENT_FILE_MODE);
  });

  testOnPosix('safeWriteFileSync creates a new environment file with mode 600 already set, not applied after the fact', async () => {
    const envDir = path.join(workDir, 'environments');
    await fs.ensureDir(envDir);
    const envFile = path.join(envDir, 'prod.bru');
    const writeFileSyncSpy = jest.spyOn(fs, 'writeFileSync');

    safeWriteFileSync(envFile, 'vars {\n  apiKey: secret\n}');

    // `mode` only takes effect on the call that creates the file — this is what
    // closes the window where a brand-new environment file would otherwise exist
    // at the OS-default (world-readable) permissions for even an instant.
    expect(writeFileSyncSpy).toHaveBeenCalledWith(envFile, expect.anything(), { mode: ENVIRONMENT_FILE_MODE });
    writeFileSyncSpy.mockRestore();
  });

  testOnPosix('safeWriteFile creates a new environment file with mode 600 already set, not applied after the fact', async () => {
    const envFile = path.join(workDir, 'environments', 'staging.yml');
    const fsExtra = require('fs-extra');
    const outputFileSyncSpy = jest.spyOn(fsExtra, 'outputFileSync');

    await safeWriteFile(envFile, 'vars:\n  apiKey: secret\n');

    expect(outputFileSyncSpy).toHaveBeenCalledWith(envFile, expect.anything(), expect.objectContaining({ mode: ENVIRONMENT_FILE_MODE }));
    outputFileSyncSpy.mockRestore();
  });

  testOnPosix('does not create the file with a restrictive mode, or chmod it, for a non-environment write', async () => {
    const requestFile = path.join(workDir, 'login.bru');
    const writeFileSyncSpy = jest.spyOn(fs, 'writeFileSync');

    safeWriteFileSync(requestFile, 'meta {}');

    expect(writeFileSyncSpy).toHaveBeenCalledWith(requestFile, expect.anything(), undefined);
    writeFileSyncSpy.mockRestore();
  });

  testOnPosix('writing through a symlinked environment file updates the link target but leaves its permissions alone', async () => {
    const envDir = path.join(workDir, 'environments');
    await fs.ensureDir(envDir);
    const target = path.join(workDir, 'outside-the-collection.txt');
    await writeFixture(target, 'original content', 0o644);
    const envFile = path.join(envDir, 'linked.bru');
    fs.symlinkSync(target, envFile);

    safeWriteFileSync(envFile, 'vars { apiKey: secret }');

    // The write follows the link (pre-existing fs behavior) — content lands on the
    // target — but the new chmod step must not force that target to 600, since it
    // is a file outside the collection the fix has no business restricting.
    expect(fs.readFileSync(target, 'utf8')).toBe('vars { apiKey: secret }');
    expect(modeOf(target)).toBe(0o644);
  });
});

// Counterpart to restrictEnvironmentFilePermissions for trees placed on disk by a
// move or a zip-import extraction, which never call safeWriteFile/safeWriteFileSync
// on the files inside — moveCollectionDirectory, renderer:import-collection-zip and
// renderer:import-workspace all rely on this to cover what per-write detection can't.
describe('restrictEnvironmentFilePermissionsRecursive', () => {
  let workDir;

  beforeEach(async () => {
    workDir = await fs.mkdtemp(path.join(os.tmpdir(), 'bruno-env-recursive-test-'));
  });

  afterEach(async () => {
    await fs.remove(workDir);
  });

  testOnPosix('restricts every environment file found anywhere under the tree', async () => {
    const envDirA = path.join(workDir, 'collection-a', 'environments');
    const envDirB = path.join(workDir, 'workspace', 'collection-b', 'environments');
    await fs.ensureDir(envDirA);
    await fs.ensureDir(envDirB);
    await writeFixture(path.join(envDirA, 'prod.bru'), 'vars {}', 0o644);
    await writeFixture(path.join(envDirB, 'staging.yml'), 'vars: {}', 0o644);

    restrictEnvironmentFilePermissionsRecursive(workDir);

    expect(modeOf(path.join(envDirA, 'prod.bru'))).toBe(ENVIRONMENT_FILE_MODE);
    expect(modeOf(path.join(envDirB, 'staging.yml'))).toBe(ENVIRONMENT_FILE_MODE);
  });

  testOnPosix('leaves non-environment files in the same tree untouched', async () => {
    const collectionDir = path.join(workDir, 'collection-a');
    await fs.ensureDir(path.join(collectionDir, 'environments'));
    await writeFixture(path.join(collectionDir, 'bruno.json'), '{}', 0o644);
    await writeFixture(path.join(collectionDir, 'login.bru'), 'meta {}', 0o644);

    restrictEnvironmentFilePermissionsRecursive(workDir);

    expect(modeOf(path.join(collectionDir, 'bruno.json'))).toBe(0o644);
    expect(modeOf(path.join(collectionDir, 'login.bru'))).toBe(0o644);
  });

  testOnPosix('does not follow a symlinked directory into another part of the tree', async () => {
    const realEnvDir = path.join(workDir, 'real-environments');
    await fs.ensureDir(realEnvDir);
    await writeFixture(path.join(realEnvDir, 'prod.bru'), 'vars {}', 0o644);
    const collectionDir = path.join(workDir, 'collection-a');
    await fs.ensureDir(collectionDir);
    fs.symlinkSync(realEnvDir, path.join(collectionDir, 'environments'));

    restrictEnvironmentFilePermissionsRecursive(workDir);

    // The walk must not descend through the symlinked "environments" directory —
    // the real file it points at, elsewhere in the tree, is left alone.
    expect(modeOf(path.join(realEnvDir, 'prod.bru'))).toBe(0o644);
  });

  testOnPosix('does not follow a symlinked file', async () => {
    const target = path.join(workDir, 'outside.txt');
    await writeFixture(target, 'secret', 0o644);
    const envDir = path.join(workDir, 'collection-a', 'environments');
    await fs.ensureDir(envDir);
    fs.symlinkSync(target, path.join(envDir, 'linked.bru'));

    restrictEnvironmentFilePermissionsRecursive(workDir);

    expect(modeOf(target)).toBe(0o644);
  });

  it('does not touch permissions on Windows', async () => {
    const envDir = path.join(workDir, 'collection-a', 'environments');
    await fs.ensureDir(envDir);
    await writeFixture(path.join(envDir, 'prod.bru'), 'vars {}', 0o644);

    const platformSpy = jest.spyOn(os, 'platform').mockReturnValue('win32');
    try {
      restrictEnvironmentFilePermissionsRecursive(workDir);
    } finally {
      platformSpy.mockRestore();
    }

    if (process.platform !== 'win32') {
      expect(modeOf(path.join(envDir, 'prod.bru'))).toBe(0o644);
    }
  });

  it('swallows the error instead of throwing when the root directory does not exist', () => {
    const missing = path.join(workDir, 'does-not-exist');
    expect(() => restrictEnvironmentFilePermissionsRecursive(missing)).not.toThrow();
  });
});
