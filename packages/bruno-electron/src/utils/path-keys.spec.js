const os = require('node:os');
const path = require('node:path');
const { isAbsolutePath, isSameOrInside, toResolvedPathKey } = require('./path-keys');

describe('isSameOrInside', () => {
  const root = path.parse(os.tmpdir()).root;

  it('matches the folder itself and folders inside it', () => {
    const parent = path.join(root, 'work');

    expect(isSameOrInside(parent, parent)).toBe(true);
    expect(isSameOrInside(parent, path.join(parent, 'api'))).toBe(true);
  });

  it('does not match a sibling that shares the name prefix', () => {
    expect(isSameOrInside(path.join(root, 'work'), path.join(root, 'workshop'))).toBe(false);
  });

  it('treats the drive or file system root as containing everything', () => {
    expect(isSameOrInside(root, path.join(root, 'work'))).toBe(true);
  });
});

describe('toResolvedPathKey', () => {
  const root = path.parse(os.tmpdir()).root;

  it('gives every spelling of one folder the same key', () => {
    const folder = path.join(root, 'work', 'api');

    expect(toResolvedPathKey(`${folder}${path.sep}`)).toBe(toResolvedPathKey(folder));
    expect(toResolvedPathKey([root.replace(/[\\/]$/, ''), 'work', 'docs', '..', 'api'].join(path.sep))).toBe(toResolvedPathKey(folder));
  });

  (process.platform === 'win32' ? it : it.skip)('ignores letter case on Windows', () => {
    expect(toResolvedPathKey(path.join(root, 'Work', 'API'))).toBe(toResolvedPathKey(path.join(root, 'work', 'api')));
  });
});

describe('isAbsolutePath', () => {
  it('accepts an absolute path only', () => {
    expect(isAbsolutePath(path.join(path.parse(os.tmpdir()).root, 'work'))).toBe(true);
    expect(isAbsolutePath(path.join('work', 'api'))).toBe(false);
    expect(isAbsolutePath('')).toBe(false);
    expect(isAbsolutePath(undefined)).toBe(false);
    expect(isAbsolutePath(['/work'])).toBe(false);
  });
});
