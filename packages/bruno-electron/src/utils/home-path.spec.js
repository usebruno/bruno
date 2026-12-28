const os = require('node:os');
const { getHomePath } = require('./home-path');

const originalPlatform = Object.getOwnPropertyDescriptor(process, 'platform');

describe('getHomePath', () => {
  afterEach(() => {
    Object.defineProperty(process, 'platform', originalPlatform);
    jest.restoreAllMocks();
  });

  it('gives the real home folder of a snap on Linux', () => {
    Object.defineProperty(process, 'platform', { value: 'linux' });
    jest.replaceProperty(process, 'env', { ...process.env, SNAP_REAL_HOME: '/home/me' });

    expect(getHomePath()).toBe('/home/me');
  });

  it('gives the account home folder outside Linux even when SNAP_REAL_HOME is set', () => {
    Object.defineProperty(process, 'platform', { value: 'darwin' });
    jest.replaceProperty(process, 'env', { ...process.env, SNAP_REAL_HOME: '/home/me' });

    expect(getHomePath()).toBe(os.homedir());
  });
});
