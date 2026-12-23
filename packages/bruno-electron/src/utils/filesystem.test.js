const { sanitizeName, nextSuffixedName, isWSLPath, normalizeWSLPath, normalizeAndResolvePath, isLargeFile, moveCollectionDirectory, writeFile, DEFAULT_GITIGNORE, isValidDotEnvFilename } = require('./filesystem.js');
const { execFileSync } = require('child_process');
const fs = require('fs-extra');
const os = require('os');
const path = require('path');

describe('writeFile', () => {
  let workDir;
  let target;

  beforeEach(async () => {
    workDir = await fs.mkdtemp(path.join(os.tmpdir(), 'bruno-write-test-'));
    target = path.join(workDir, 'request.bru');
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    await fs.remove(workDir);
  });

  it('replaces text and binary contents successfully', async () => {
    await fs.writeFile(target, 'old request');
    await writeFile(target, 'updated request');
    expect(await fs.readFile(target, 'utf8')).toBe('updated request');

    const binary = Buffer.from([0, 1, 255, 42]);
    await writeFile(target, binary, true);
    expect(await fs.readFile(target)).toEqual(binary);
  });

  it('preserves the previous file after a partial temporary write fails and allows retry', async () => {
    const previous = Buffer.from('previous saved request');
    await fs.writeFile(target, previous);
    const originalWriteFileSync = fs.writeFileSync.bind(fs);
    let injected = false;
    jest.spyOn(fs, 'writeFileSync').mockImplementation((fd, buffer, ...args) => {
      if (!injected) {
        injected = true;
        originalWriteFileSync(fd, Buffer.from('partial'));
        const error = new Error('disk full');
        error.code = 'ENOSPC';
        throw error;
      }
      return originalWriteFileSync(fd, buffer, ...args);
    });

    await expect(writeFile(target, 'replacement request')).rejects.toMatchObject({ code: 'ENOSPC' });
    expect(await fs.readFile(target)).toEqual(previous);
    expect((await fs.readdir(workDir)).sort()).toEqual(['request.bru']);

    jest.restoreAllMocks();
    await writeFile(target, 'replacement request');
    expect(await fs.readFile(target, 'utf8')).toBe('replacement request');
  });

  it('preserves the previous file and removes the temporary file when rename fails', async () => {
    const previous = Buffer.from('previous saved request');
    await fs.writeFile(target, previous);
    jest.spyOn(fs, 'renameSync').mockImplementationOnce(() => {
      throw Object.assign(new Error('rename failed'), { code: 'EIO' });
    });

    await expect(writeFile(target, 'replacement request')).rejects.toMatchObject({ code: 'EIO' });
    expect(await fs.readFile(target)).toEqual(previous);
    expect((await fs.readdir(workDir)).sort()).toEqual(['request.bru']);
  });

  it.each(['.env', '.env.local', 'request.bru'])('keeps leftover %s save contents out of Git with the default collection ignore rules', async (filename) => {
    const git = (...args) => execFileSync('git', args, { cwd: workDir, encoding: 'utf8' });
    git('init', '--quiet');
    await fs.writeFile(path.join(workDir, '.gitignore'), DEFAULT_GITIGNORE);
    const nestedDir = path.join(workDir, 'nested');
    const destination = path.join(nestedDir, filename);
    await fs.outputFile(destination, 'original bytes');
    const renameError = Object.assign(new Error('rename failed'), { code: 'EIO' });
    jest.spyOn(fs, 'renameSync').mockImplementationOnce(() => { throw renameError; });
    jest.spyOn(fs, 'unlinkSync').mockImplementationOnce(() => { throw new Error('cleanup failed'); });

    await expect(writeFile(destination, 'SECRET=test-value')).rejects.toBe(renameError);
    expect(await fs.readFile(destination, 'utf8')).toBe('original bytes');
    const leftovers = (await fs.readdir(nestedDir)).filter((name) => name !== filename);
    expect(leftovers).toHaveLength(1);
    const [tempName] = leftovers;
    expect(tempName).toMatch(/^\.env-bruno-save-[a-f0-9]{24}\.tmp$/);
    expect(isValidDotEnvFilename(tempName)).toBe(false);
    expect(await fs.readFile(path.join(nestedDir, tempName), 'utf8')).toBe('SECRET=test-value');
    const relativePath = `nested/${tempName}`;
    expect(git('check-ignore', '-v', '--', relativePath)).toMatch(/^\.gitignore:\d+:\.env\*\t/);
    git('add', '.');
    expect(git('ls-files', '--', relativePath)).toBe('');
  });

  it('preserves the previous file and cleans up when syncing fails', async () => {
    const previous = Buffer.from('previous saved request');
    await fs.writeFile(target, previous);
    jest.spyOn(fs, 'fsyncSync').mockImplementationOnce(() => {
      throw Object.assign(new Error('sync failed'), { code: 'EIO' });
    });

    await expect(writeFile(target, 'replacement request')).rejects.toMatchObject({ code: 'EIO' });
    expect(await fs.readFile(target)).toEqual(previous);
    expect((await fs.readdir(workDir)).sort()).toEqual(['request.bru']);
  });

  it('preserves a destination changed by another writer before replacement', async () => {
    await fs.writeFile(target, 'old');
    const originalSync = fs.fsyncSync.bind(fs);
    const updated = path.join(workDir, 'external.bru');
    jest.spyOn(fs, 'fsyncSync').mockImplementationOnce((fd) => {
      fs.writeFileSync(updated, 'external update');
      fs.renameSync(updated, target);
      return originalSync(fd);
    });

    await expect(writeFile(target, 'replacement')).rejects.toMatchObject({ code: 'EBUSY' });
    expect(await fs.readFile(target, 'utf8')).toBe('external update');
    expect(await fs.readdir(workDir)).toEqual(['request.bru']);
  });

  it('rejects a file changed before the non-truncating writability probe', async () => {
    await fs.writeFile(target, 'old');
    const updated = path.join(workDir, 'external.bru');
    await fs.writeFile(updated, 'external update');
    const originalOpen = fs.openSync.bind(fs);
    jest.spyOn(fs, 'openSync').mockImplementationOnce((pathname, flags) => {
      if (process.platform !== 'win32') {
        expect(flags & fs.constants.O_NONBLOCK).toBe(fs.constants.O_NONBLOCK);
      }
      fs.renameSync(updated, target);
      return originalOpen(pathname, flags);
    });

    await expect(writeFile(target, 'replacement')).rejects.toMatchObject({ code: 'EBUSY' });
    expect(await fs.readFile(target, 'utf8')).toBe('external update');
    expect(await fs.readdir(workDir)).toEqual(['request.bru']);
  });

  it('creates parent directories and preserves default permissions for new files', async () => {
    const nestedTarget = path.join(workDir, 'nested', 'new.bru');
    await writeFile(nestedTarget, 'new request');
    expect(await fs.readFile(nestedTarget, 'utf8')).toBe('new request');
    if (process.platform !== 'win32') {
      expect((await fs.stat(nestedTarget)).mode & 0o777).toBe(0o666 & ~process.umask());
    }
  });

  it('preserves existing file permissions', async () => {
    if (process.platform === 'win32') return;
    await fs.writeFile(target, 'old');
    await fs.chmod(target, 0o640);
    await writeFile(target, 'updated');
    expect((await fs.stat(target)).mode & 0o777).toBe(0o640);
  });

  it('writes through a symbolic link without replacing the link', async () => {
    if (process.platform === 'win32') return;
    const realTarget = path.join(workDir, 'real.bru');
    const linkTarget = path.join(workDir, 'linked.bru');
    await fs.writeFile(realTarget, 'old');
    await fs.symlink(realTarget, linkTarget);
    await writeFile(linkTarget, 'updated');
    expect(await fs.readFile(realTarget, 'utf8')).toBe('updated');
    expect((await fs.lstat(linkTarget)).isSymbolicLink()).toBe(true);
  });

  it.each(['relative', 'absolute', 'chained'])('creates a missing %s symbolic link target without replacing the link', async (kind) => {
    if (process.platform === 'win32') return;
    const linkTarget = path.join(workDir, 'linked.bru');
    const nextLink = path.join(workDir, 'next.bru');
    if (kind === 'chained') {
      await fs.symlink('request.bru', nextLink);
    }
    await fs.symlink(kind === 'absolute' ? target : kind === 'chained' ? 'next.bru' : 'request.bru', linkTarget);

    await writeFile(linkTarget, 'updated');

    expect(await fs.readFile(target, 'utf8')).toBe('updated');
    expect((await fs.lstat(linkTarget)).isSymbolicLink()).toBe(true);
    if (kind === 'chained') {
      expect((await fs.lstat(nextLink)).isSymbolicLink()).toBe(true);
    }
  });

  it('rejects cyclic symbolic links without replacing either link', async () => {
    if (process.platform === 'win32') return;
    const linkTarget = path.join(workDir, 'linked.bru');
    await fs.symlink('linked.bru', target);
    await fs.symlink('request.bru', linkTarget);

    await expect(writeFile(target, 'updated')).rejects.toMatchObject({ code: 'ELOOP' });
    expect(await fs.readlink(target)).toBe('linked.bru');
    expect(await fs.readlink(linkTarget)).toBe('request.bru');
  });

  it('resolves a missing link target relative to a symbolic parent directory', async () => {
    if (process.platform === 'win32') return;
    const actualDir = path.join(workDir, 'actual');
    await fs.ensureDir(path.join(actualDir, 'nested'));
    await fs.symlink(path.join(actualDir, 'nested'), path.join(workDir, 'alias'));
    const linkTarget = path.join(workDir, 'linked.bru');
    await fs.symlink(`alias${path.sep}..${path.sep}request.bru`, linkTarget);

    await writeFile(linkTarget, 'updated');

    expect(await fs.readFile(path.join(actualDir, 'request.bru'), 'utf8')).toBe('updated');
    expect(await fs.pathExists(target)).toBe(false);
    expect((await fs.lstat(linkTarget)).isSymbolicLink()).toBe(true);
  });

  it.each([path.sep, `${path.sep}.`])('rejects directory-only link suffix %s without replacing a regular file', async (suffix) => {
    if (process.platform === 'win32') return;
    const linkTarget = path.join(workDir, 'linked.bru');
    await fs.writeFile(target, 'old');
    await fs.symlink(`request.bru${suffix}`, linkTarget);

    await expect(writeFile(linkTarget, 'updated')).rejects.toMatchObject({ code: 'ENOTDIR' });
    expect(await fs.readFile(target, 'utf8')).toBe('old');
    expect((await fs.lstat(linkTarget)).isSymbolicLink()).toBe(true);
  });

  it('rejects a missing link destination outside the source directory without explicit authorization', async () => {
    if (process.platform === 'win32') return;
    const collection = path.join(workDir, 'collection');
    await fs.ensureDir(collection);
    const linkTarget = path.join(collection, 'linked.bru');
    await fs.symlink(target, linkTarget);

    await expect(writeFile(linkTarget, 'updated')).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await fs.pathExists(target)).toBe(false);
    expect((await fs.lstat(linkTarget)).isSymbolicLink()).toBe(true);
  });

  it('refuses to replace hardlinked files', async () => {
    if (process.platform === 'win32') return;
    const hardlink = path.join(workDir, 'hardlink.bru');
    await fs.writeFile(target, 'old');
    await fs.link(target, hardlink);
    await expect(writeFile(target, 'updated')).rejects.toThrow(/hardlinked file/);
    expect(await fs.readFile(target, 'utf8')).toBe('old');
    expect(await fs.readFile(hardlink, 'utf8')).toBe('old');
  });

  it('writes a destination with a long basename using a short temporary name', async () => {
    const longTarget = path.join(workDir, `${'a'.repeat(220)}.bru`);
    await writeFile(longTarget, 'long path request');
    expect(await fs.readFile(longTarget, 'utf8')).toBe('long path request');
  });

  it('falls back to preserving gid when fchownSync throws EPERM for a different uid', async () => {
    if (process.platform === 'win32') return;
    await fs.writeFile(target, 'old');

    const originalStatSync = fs.statSync.bind(fs);
    jest.spyOn(fs, 'statSync').mockImplementation((p, opts) => {
      const stat = originalStatSync(p, opts);
      if (p === target && stat) {
        return {
          ...stat,
          isFile: () => true,
          uid: 1001,
          gid: 2002
        };
      }
      return stat;
    });

    const originalFstatSync = fs.fstatSync.bind(fs);
    jest.spyOn(fs, 'fstatSync').mockImplementation((fd) => {
      const stat = originalFstatSync(fd);
      return { ...stat, uid: 1000, gid: 2000 };
    });

    const fchownCalls = [];
    jest.spyOn(fs, 'fchownSync').mockImplementation((_fd, uid, gid) => {
      fchownCalls.push([uid, gid]);
      if (uid === 1001) {
        throw Object.assign(new Error('operation not permitted'), { code: 'EPERM' });
      }
    });

    await writeFile(target, 'updated');
    expect(await fs.readFile(target, 'utf8')).toBe('updated');
    expect(fchownCalls).toEqual([
      [1001, 2002],
      [1000, 2002]
    ]);
    expect((await fs.readdir(workDir)).sort()).toEqual(['request.bru']);
  });

  it('succeeds when fchownSync always throws EPERM or ENOSYS and leaves no temporary files', async () => {
    if (process.platform === 'win32') return;
    await fs.writeFile(target, 'old');

    const originalStatSync = fs.statSync.bind(fs);
    jest.spyOn(fs, 'statSync').mockImplementation((p, opts) => {
      const stat = originalStatSync(p, opts);
      if (p === target && stat) {
        return {
          ...stat,
          isFile: () => true,
          uid: 1001,
          gid: 2002
        };
      }
      return stat;
    });

    const originalFstatSync = fs.fstatSync.bind(fs);
    jest.spyOn(fs, 'fstatSync').mockImplementation((fd) => {
      const stat = originalFstatSync(fd);
      return { ...stat, uid: 1000, gid: 2000 };
    });

    for (const code of ['EPERM', 'ENOSYS']) {
      jest.spyOn(fs, 'fchownSync').mockImplementation(() => {
        throw Object.assign(new Error(`fchown ${code}`), { code });
      });

      await writeFile(target, `updated-${code}`);
      expect(await fs.readFile(target, 'utf8')).toBe(`updated-${code}`);
      expect((await fs.readdir(workDir)).sort()).toEqual(['request.bru']);
    }
  });

  it('rethrows unexpected fchownSync errors, preserves previous content, and cleans up temporary files', async () => {
    if (process.platform === 'win32') return;
    const previous = Buffer.from('previous saved request');
    await fs.writeFile(target, previous);

    const originalStatSync = fs.statSync.bind(fs);
    jest.spyOn(fs, 'statSync').mockImplementation((p, opts) => {
      const stat = originalStatSync(p, opts);
      if (p === target && stat) {
        return {
          ...stat,
          isFile: () => true,
          uid: 1001,
          gid: 2002
        };
      }
      return stat;
    });

    const originalFstatSync = fs.fstatSync.bind(fs);
    jest.spyOn(fs, 'fstatSync').mockImplementation((fd) => {
      const stat = originalFstatSync(fd);
      return { ...stat, uid: 1000, gid: 2000 };
    });

    jest.spyOn(fs, 'fchownSync').mockImplementation(() => {
      throw Object.assign(new Error('i/o error'), { code: 'EIO' });
    });

    await expect(writeFile(target, 'replacement request')).rejects.toMatchObject({ code: 'EIO' });
    expect(await fs.readFile(target)).toEqual(previous);
    expect((await fs.readdir(workDir)).sort()).toEqual(['request.bru']);
  });

  it('ignores ENOSYS and ENOTSUP from fchmodSync while rethrowing EIO', async () => {
    const previous = Buffer.from('previous saved request');
    await fs.writeFile(target, previous);

    for (const code of ['ENOSYS', 'ENOTSUP']) {
      jest.spyOn(fs, 'fchmodSync').mockImplementationOnce(() => {
        throw Object.assign(new Error(`fchmod ${code}`), { code });
      });

      await writeFile(target, `updated-${code}`);
      expect(await fs.readFile(target, 'utf8')).toBe(`updated-${code}`);
      expect((await fs.readdir(workDir)).sort()).toEqual(['request.bru']);
    }

    await fs.writeFile(target, previous);
    jest.spyOn(fs, 'fchmodSync').mockImplementationOnce(() => {
      throw Object.assign(new Error('fchmod EIO'), { code: 'EIO' });
    });

    await expect(writeFile(target, 'replacement request')).rejects.toMatchObject({ code: 'EIO' });
    expect(await fs.readFile(target)).toEqual(previous);
    expect((await fs.readdir(workDir)).sort()).toEqual(['request.bru']);
  });
});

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
