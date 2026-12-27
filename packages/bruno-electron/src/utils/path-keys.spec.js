const os = require('node:os');
const path = require('node:path');
const { isSameOrInside } = require('./path-keys');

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
