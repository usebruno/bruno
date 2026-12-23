const { sanitizeName, nextSuffixedName, isWSLPath, normalizeWSLPath, normalizeAndResolvePath, isLargeFile, moveCollectionDirectory, isSymbolicLink, getCollectionStats, createSafeFileWriter } = require('./filesystem.js');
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

describe('getCollectionStats', () => {
  let dir;

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bruno-stats-test-'));
  });

  afterEach(async () => {
    await fs.remove(dir);
  });

  it('counts the files of .bru and YAML collections', async () => {
    await fs.outputFile(path.join(dir, 'opencollection.yml'), 'info: {}');
    await fs.outputFile(path.join(dir, 'users', 'folder.yml'), 'info: {}');
    await fs.outputFile(path.join(dir, 'users', 'list.yml'), 'info: {}');
    await fs.outputFile(path.join(dir, 'users', 'get.yaml'), 'info: {}');
    await fs.outputFile(path.join(dir, 'legacy.bru'), 'meta {}');
    await fs.outputFile(path.join(dir, 'notes.txt'), 'not a collection file');
    await fs.outputFile(path.join(dir, 'node_modules', 'pkg', 'skip.yml'), 'info: {}');

    const { filesCount } = await getCollectionStats(dir);

    expect(filesCount).toBe(5);
  });

  // junctions, as file links need extra rights on Windows
  it.each(['.yml', '.yaml', '.bru'])('skips a %s link whose target is missing', async (ext) => {
    await fs.outputFile(path.join(dir, 'list.yml'), 'info: {}');
    await fs.symlink(path.join(dir, 'missing'), path.join(dir, `broken${ext}`), 'junction');

    const { filesCount } = await getCollectionStats(dir);

    expect(filesCount).toBe(1);
  });
});

describe('isSymbolicLink', () => {
  let dir;

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bruno-link-test-'));
  });

  afterEach(async () => {
    await fs.remove(dir);
  });

  it('is true for a link to a folder that exists', async () => {
    await fs.mkdirp(path.join(dir, 'target'));
    await fs.symlink(path.join(dir, 'target'), path.join(dir, 'link'), 'junction');

    expect(isSymbolicLink(path.join(dir, 'link'))).toBe(true);
  });

  it('is false for a plain folder, a plain file, a missing path and a link whose target is missing', async () => {
    await fs.outputFile(path.join(dir, 'file.yml'), '');
    await fs.symlink(path.join(dir, 'missing'), path.join(dir, 'broken'), 'junction');

    expect(isSymbolicLink(dir)).toBe(false);
    expect(isSymbolicLink(path.join(dir, 'file.yml'))).toBe(false);
    expect(isSymbolicLink(path.join(dir, 'nothing-here'))).toBe(false);
    expect(isSymbolicLink(path.join(dir, 'broken'))).toBe(false);
  });
});

describe('createSafeFileWriter', () => {
  let dir;

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bruno-writer-test-'));
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    await fs.remove(dir);
  });

  it('writes every file, shortening names that are too long as safeWriteFileSync does', async () => {
    const { write } = createSafeFileWriter();
    const longName = `${'a'.repeat(300)}.yml`;

    await Promise.all([
      write(path.join(dir, 'one.yml'), 'first'),
      write(path.join(dir, 'two.yml'), 'second'),
      write(path.join(dir, longName), 'long')
    ]);

    expect(await fs.readFile(path.join(dir, 'one.yml'), 'utf8')).toBe('first');
    expect(await fs.readFile(path.join(dir, 'two.yml'), 'utf8')).toBe('second');
    const names = await fs.readdir(dir);
    expect(names).toHaveLength(3);
    expect(names.every((name) => name.length <= 255)).toBe(true);
  });

  it('keeps no more than its limit of files open at once', async () => {
    const fsPromises = require('fs/promises');
    const realWriteFile = fsPromises.writeFile;
    let open = 0;
    let mostOpen = 0;
    jest.spyOn(fsPromises, 'writeFile').mockImplementation(async (...args) => {
      open++;
      mostOpen = Math.max(mostOpen, open);
      await new Promise((resolve) => setTimeout(resolve, 5));
      await realWriteFile(...args);
      open--;
    });
    const { write } = createSafeFileWriter(3);

    await Promise.all(Array.from({ length: 20 }, (_, i) => write(path.join(dir, `r${i}.yml`), `${i}`)));

    expect(mostOpen).toBe(3);
    expect(await fs.readdir(dir)).toHaveLength(20);
  });

  it('rejects a failed write and goes on with the others', async () => {
    const { write } = createSafeFileWriter(1);

    const results = await Promise.allSettled([
      write(path.join(dir, 'missing-folder', 'r.yml'), 'x'),
      write(path.join(dir, 'ok.yml'), 'ok')
    ]);

    expect(results.map((result) => result.status)).toEqual(['rejected', 'fulfilled']);
    expect(await fs.readFile(path.join(dir, 'ok.yml'), 'utf8')).toBe('ok');
  });

  it('writes to one file in the order they were asked for, even after one fails', async () => {
    const fsPromises = require('fs/promises');
    const calls = [];
    jest.spyOn(fsPromises, 'writeFile').mockImplementation(async (filePath, data) => {
      calls.push(`start ${data}`);
      // the earlier the write, the longer it takes
      await new Promise((resolve) => setTimeout(resolve, { first: 30, second: 15, third: 1 }[data]));
      calls.push(`end ${data}`);
      if (data === 'first') throw new Error('disk error');
    });
    const { write } = createSafeFileWriter();

    const results = await Promise.allSettled([
      write(path.join(dir, 'a.js'), 'first'),
      write(path.join(dir, 'a.js'), 'second'),
      write(path.join(dir, 'A.js'), 'third')
    ]);

    expect(results.map((result) => result.status)).toEqual(['rejected', 'fulfilled', 'fulfilled']);
    expect(calls).toEqual(['start first', 'end first', 'start second', 'end second', 'start third', 'end third']);
  });

  it('finishes the open writes and drops the waiting ones when stopped', async () => {
    const fsPromises = require('fs/promises');
    const realWriteFile = fsPromises.writeFile;
    const { write, stop } = createSafeFileWriter(1);
    let writes;
    await new Promise((opened) => {
      jest.spyOn(fsPromises, 'writeFile').mockImplementation(async (...args) => {
        opened();
        await new Promise((resolve) => setTimeout(resolve, 20));
        await realWriteFile(...args);
      });
      writes = Promise.allSettled([
        write(path.join(dir, 'open.yml'), 'open'),
        write(path.join(dir, 'waiting.yml'), 'waiting')
      ]);
    });

    await stop();

    expect(await fs.readdir(dir)).toEqual(['open.yml']);
    await expect(write(path.join(dir, 'late.yml'), 'late')).rejects.toThrow();
    expect((await writes).map((result) => result.status)).toEqual(['fulfilled', 'rejected']);
    expect(await fs.readdir(dir)).toEqual(['open.yml']);
  });
});
