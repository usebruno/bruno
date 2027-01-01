const { sanitizeName, nextSuffixedName, isWSLPath, normalizeWSLPath, normalizeAndResolvePath, isLargeFile, moveCollectionDirectory, writeFile, safeWriteFileSync } = require('./filesystem.js');
const fs = require('fs-extra');
const os = require('os');
const path = require('path');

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
});

describe('safe file writes', () => {
  let workDir;
  let target;

  beforeEach(async () => {
    workDir = await fs.mkdtemp(path.join(os.tmpdir(), 'bruno-write-test-'));
    target = path.join(workDir, 'request.bru');
    await fs.writeFile(target, 'previous content');
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    await fs.remove(workDir);
  });

  it('replaces text and binary content through writeFile', async () => {
    await writeFile(target, 'updated content');
    expect(fs.readFileSync(target, 'utf8')).toBe('updated content');

    const binary = Buffer.from([0, 1, 255, 42]);
    await writeFile(target, binary, true);
    expect(fs.readFileSync(target)).toEqual(binary);
    expect(fs.readdirSync(workDir)).toEqual(['request.bru']);
  });

  it('creates missing parent directories for a new file', async () => {
    const nested = path.join(workDir, 'nested', 'dir', 'new.bru');

    await writeFile(nested, 'fresh content');

    expect(fs.readFileSync(nested, 'utf8')).toBe('fresh content');
  });

  it('preserves the existing file mode', async () => {
    if (process.platform === 'win32') return;
    fs.chmodSync(target, 0o600);

    await writeFile(target, 'mode content');

    expect(fs.statSync(target).mode & 0o777).toBe(0o600);
  });

  it('preserves the existing file mode independently of the process umask', async () => {
    if (process.platform === 'win32') return;
    const previousUmask = process.umask(0o022);
    try {
      fs.chmodSync(target, 0o664);

      await writeFile(target, 'umask content');

      expect(fs.statSync(target).mode & 0o777).toBe(0o664);
    } finally {
      process.umask(previousUmask);
    }
  });

  it('preserves a symlink and writes through to an existing target', async () => {
    if (process.platform === 'win32') return;
    const realTarget = path.join(workDir, 'real-target.bru');
    const linkPath = path.join(workDir, 'link.bru');
    await fs.writeFile(realTarget, 'real content');
    await fs.symlinkSync('real-target.bru', linkPath);

    await writeFile(linkPath, 'updated through link');

    expect(fs.lstatSync(linkPath).isSymbolicLink()).toBe(true);
    expect(fs.readFileSync(realTarget, 'utf8')).toBe('updated through link');
  });

  it('preserves a dangling symlink and creates its missing target', async () => {
    if (process.platform === 'win32') return;
    const missingTarget = path.join(workDir, 'missing-target.bru');
    const linkPath = path.join(workDir, 'dangling.bru');
    await fs.symlinkSync('missing-target.bru', linkPath);

    await writeFile(linkPath, 'created through link');

    expect(fs.lstatSync(linkPath).isSymbolicLink()).toBe(true);
    expect(fs.readFileSync(missingTarget, 'utf8')).toBe('created through link');
  });

  it('resolves a symlinked directory before collapsing .. in a symlink target', async () => {
    if (process.platform === 'win32') return;
    const local = path.join(workDir, 'local');
    const actual = path.join(workDir, 'actual');
    await fs.mkdirp(path.join(actual, 'deep'));
    await fs.mkdirp(local);
    await fs.writeFile(path.join(local, 'target.bru'), 'local content');
    await fs.writeFile(path.join(actual, 'target.bru'), 'actual content');
    await fs.symlinkSync('../actual/deep', path.join(local, 'via'));
    const linkPath = path.join(local, 'request.bru');
    await fs.symlinkSync('via/../target.bru', linkPath);

    await writeFile(linkPath, 'updated through link');

    expect(fs.lstatSync(linkPath).isSymbolicLink()).toBe(true);
    expect(fs.readFileSync(path.join(actual, 'target.bru'), 'utf8')).toBe('updated through link');
    expect(fs.readFileSync(path.join(local, 'target.bru'), 'utf8')).toBe('local content');
  });

  it('creates a dangling target behind a symlinked directory and ..', async () => {
    if (process.platform === 'win32') return;
    const local = path.join(workDir, 'local');
    const actual = path.join(workDir, 'actual');
    await fs.mkdirp(path.join(actual, 'deep'));
    await fs.mkdirp(local);
    await fs.symlinkSync('../actual/deep', path.join(local, 'via'));
    const linkPath = path.join(local, 'dangling.bru');
    await fs.symlinkSync('via/../missing/target.bru', linkPath);

    await writeFile(linkPath, 'created through link');

    expect(fs.lstatSync(linkPath).isSymbolicLink()).toBe(true);
    expect(fs.readFileSync(path.join(actual, 'missing', 'target.bru'), 'utf8')).toBe('created through link');
  });

  it('resolves a relative symlink target from the current working directory', async () => {
    if (process.platform === 'win32') return;
    const childDir = await fs.mkdtemp(path.join(workDir, 'relative-'));
    const intended = path.join(workDir, 'relative-target.bru');
    const decoy = path.join(childDir, 'relative-target.bru');
    await fs.writeFile(intended, 'parent content');
    await fs.writeFile(decoy, 'child content');
    await fs.symlinkSync('../relative-target.bru', path.join(childDir, 'request.bru'));
    const previousCwd = process.cwd();
    process.chdir(childDir);
    try {
      await writeFile('request.bru', 'updated through link');
    } finally {
      process.chdir(previousCwd);
    }

    expect(fs.readFileSync(intended, 'utf8')).toBe('updated through link');
    expect(fs.readFileSync(decoy, 'utf8')).toBe('child content');
  });

  it('resolves a relative symlink target from the current working directory for safeWriteFileSync', () => {
    if (process.platform === 'win32') return;
    const childDir = fs.mkdtempSync(path.join(workDir, 'relative-sync-'));
    const intended = path.join(workDir, 'relative-sync-target.bru');
    const decoy = path.join(childDir, 'relative-sync-target.bru');
    fs.writeFileSync(intended, 'parent content');
    fs.writeFileSync(decoy, 'child content');
    fs.symlinkSync('../relative-sync-target.bru', path.join(childDir, 'request.bru'));
    const previousCwd = process.cwd();
    process.chdir(childDir);
    try {
      safeWriteFileSync('request.bru', 'updated through link');
    } finally {
      process.chdir(previousCwd);
    }

    expect(fs.readFileSync(intended, 'utf8')).toBe('updated through link');
    expect(fs.readFileSync(decoy, 'utf8')).toBe('child content');
  });

  it('resolves a chain of 40 symlinked files and rejects a longer chain', async () => {
    if (process.platform === 'win32') return;
    const baseDir = fs.realpathSync(workDir);
    const realTarget = path.join(baseDir, 'chain-target.bru');
    await fs.writeFile(realTarget, 'chain content');
    let previous = realTarget;
    for (let index = 0; index < 40; index += 1) {
      const link = path.join(baseDir, `chain-${index}.bru`);
      await fs.symlinkSync(path.basename(previous), link);
      previous = link;
    }

    await writeFile(previous, 'updated chain');

    expect(fs.readFileSync(realTarget, 'utf8')).toBe('updated chain');

    const longTarget = path.join(baseDir, 'long-target.bru');
    await fs.writeFile(longTarget, 'long content');
    let longer = longTarget;
    for (let index = 0; index < 45; index += 1) {
      const link = path.join(baseDir, `long-${index}.bru`);
      await fs.symlinkSync(path.basename(longer), link);
      longer = link;
    }

    await expect(writeFile(longer, 'should fail')).rejects.toMatchObject({ code: 'ELOOP' });
    expect(fs.readFileSync(longTarget, 'utf8')).toBe('long content');
  });

  it('keeps the previous file and removes the temp file when the write fails with ENOSPC', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    const originalOutputFileSync = fs.outputFileSync.bind(fs);
    jest.spyOn(fs, 'outputFileSync').mockImplementationOnce((filePath, data, options) => {
      originalOutputFileSync(filePath, 'partial', options);
      const error = new Error('no space left on device');
      error.code = 'ENOSPC';
      throw error;
    });

    await expect(writeFile(target, 'replacement content')).rejects.toMatchObject({ code: 'ENOSPC' });

    expect(fs.readFileSync(target, 'utf8')).toBe('previous content');
    expect(fs.readdirSync(workDir)).toEqual(['request.bru']);
  });

  it('keeps the previous file and removes the temp file when rename fails', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.spyOn(fs, 'renameSync').mockImplementationOnce(() => {
      const error = new Error('rename failed');
      error.code = 'EIO';
      throw error;
    });

    await expect(writeFile(target, 'replacement content')).rejects.toMatchObject({ code: 'EIO' });

    expect(fs.readFileSync(target, 'utf8')).toBe('previous content');
    expect(fs.readdirSync(workDir)).toEqual(['request.bru']);
  });

  it('keeps the previous file when safeWriteFileSync fails', () => {
    safeWriteFileSync(target, 'sync content');
    expect(fs.readFileSync(target, 'utf8')).toBe('sync content');

    const originalOutputFileSync = fs.outputFileSync.bind(fs);
    jest.spyOn(fs, 'outputFileSync').mockImplementationOnce((filePath, data, options) => {
      originalOutputFileSync(filePath, 'partial', options);
      const error = new Error('no space left on device');
      error.code = 'ENOSPC';
      throw error;
    });

    expect(() => safeWriteFileSync(target, 'sync replacement')).toThrow('no space left on device');

    expect(fs.readFileSync(target, 'utf8')).toBe('sync content');
    expect(fs.readdirSync(workDir)).toEqual(['request.bru']);
  });
});
