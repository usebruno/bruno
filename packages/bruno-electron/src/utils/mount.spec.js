const { isDenied, resolveDenylist } = require('./mount');

describe('mount denylist', () => {
  test('plain folder paths deny the folder and its descendants without matching prefixes', () => {
    const denylist = resolveDenylist(['parent/child']);

    expect(isDenied('parent/child', denylist)).toBe(true);
    expect(isDenied('parent/child/request.bru', denylist)).toBe(true);
    expect(isDenied('parent/children/request.bru', denylist)).toBe(false);
  });

  test('preserves glob matching for default denylist entries', () => {
    expect(isDenied('nested/.DS_Store', resolveDenylist())).toBe(true);
  });

  test('folder entries with a trailing separator deny the folder and its descendants', () => {
    const denylist = resolveDenylist(['hidden/']);

    expect(isDenied('hidden', denylist)).toBe(true);
    expect(isDenied('hidden/request.bru', denylist)).toBe(true);
    expect(isDenied('hidden-other/request.bru', denylist)).toBe(false);
  });

  test('a glob denies the path it matches and not files beneath that directory', () => {
    const denylist = resolveDenylist(['**/hidden']);

    expect(isDenied('nested/hidden', denylist)).toBe(true);
    expect(isDenied('nested/hidden/request.bru', denylist)).toBe(false);
    expect(isDenied('nested/visible/request.bru', denylist)).toBe(false);
  });

  test('a trailing slash on a glob does not match every path', () => {
    expect(isDenied('foo/bar.bru', resolveDenylist(['**/']))).toBe(false);
    expect(isDenied('visible.bru', resolveDenylist(['*/']))).toBe(false);
    expect(isDenied('dir/file.bru', resolveDenylist(['*/']))).toBe(false);
  });

  test('skips empty and slash-only plain patterns', () => {
    const denylist = resolveDenylist(['', '/', '//', 'hidden']);

    expect(isDenied('hidden/request.bru', denylist)).toBe(true);
    expect(isDenied('visible.bru', denylist)).toBe(false);
  });

  test('walk prunes plain ignored directories without descending', () => {
    const fs = require('node:fs');
    const os = require('node:os');
    const path = require('node:path');
    const { walk } = require('./mount');
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bruno-walk-deny-'));

    try {
      fs.mkdirSync(path.join(root, 'hidden'));
      fs.writeFileSync(path.join(root, 'hidden', 'request.bru'), 'hidden');
      fs.writeFileSync(path.join(root, 'visible.bru'), 'visible');

      const files = walk(root, resolveDenylist(['hidden'])).map((f) => f.relativePath);
      expect(files).toEqual(['visible.bru']);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  test('walk still lists files under a directory that only matches a non-cascading glob', () => {
    const fs = require('node:fs');
    const os = require('node:os');
    const path = require('node:path');
    const { walk } = require('./mount');
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bruno-walk-glob-'));

    try {
      fs.mkdirSync(path.join(root, 'nested', 'hidden'), { recursive: true });
      fs.writeFileSync(path.join(root, 'nested', 'hidden', 'request.bru'), 'nested-hidden');
      fs.writeFileSync(path.join(root, 'visible.bru'), 'visible');

      const files = walk(root, resolveDenylist(['**/hidden'])).map((f) => f.relativePath).sort();
      expect(files).toEqual([
        path.join('nested', 'hidden', 'request.bru'),
        'visible.bru'
      ].sort());
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  test('walkAsync returns what walk returns, in the same order', async () => {
    const fs = require('node:fs');
    const os = require('node:os');
    const path = require('node:path');
    const { walk, walkAsync } = require('./mount');
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bruno-walk-async-'));

    try {
      for (const dir of ['a/b/c', 'a/d', 'e', 'hidden/x', 'node_modules/pkg', 'environments']) {
        fs.mkdirSync(path.join(root, dir), { recursive: true });
      }
      for (const file of ['bruno.json', 'a/one.bru', 'a/b/two.bru', 'a/b/c/three.bru', 'a/d/four.yml', 'e/five.bru',
        'hidden/x/six.bru', 'node_modules/pkg/seven.bru', 'environments/dev.bru', 'a/.DS_Store']) {
        fs.writeFileSync(path.join(root, file), file);
      }
      try {
        // a link back to an ancestor must not be walked twice
        fs.symlinkSync(path.join(root, 'a'), path.join(root, 'a', 'b', 'loop'), 'junction');
      } catch (_) {}

      const denylist = resolveDenylist(['hidden']);
      const expected = walk(root, denylist);
      expect(expected.length).toBeGreaterThan(0);
      expect(await walkAsync(root, denylist)).toEqual(expected);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  test('walkAsync applies every kind of ignore pattern as walk does', async () => {
    const fs = require('node:fs');
    const os = require('node:os');
    const path = require('node:path');
    const { walk, walkAsync } = require('./mount');
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bruno-walk-async-deny-'));

    try {
      for (const dir of ['.dot/inner', 'a/skip', 'a/b', 'deep/er']) {
        fs.mkdirSync(path.join(root, dir), { recursive: true });
      }
      // `**/.DS_Store` does not reach into a dot folder, so .dot/.DS_Store is listed
      for (const file of ['.DS_Store', 'a/.DS_Store', '.dot/.DS_Store', '.dot/inner/r.bru', 'a/Thumbs.db', 'a/thumbs.db',
        'a/skip/r.bru', 'a/b/r.yml', 'a/b/r.bru', 'deep/er/r.bru', 'keep me.bru']) {
        fs.writeFileSync(path.join(root, file), file);
      }

      for (const patterns of [[], ['skip'], ['a/skip/'], ['**/skip'], ['*.bru'], ['**/*.yml'], ['deep/**'], ['**/keep me.bru'], ['**/.dot']]) {
        const denylist = resolveDenylist(patterns);
        expect(await walkAsync(root, denylist)).toEqual(walk(root, denylist));
      }
      expect((await walkAsync(root, resolveDenylist([]))).map((f) => f.relativePath)).toContain(path.join('.dot', '.DS_Store'));
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
