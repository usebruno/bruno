const mockValues = new Map();

jest.mock('electron-store', () => jest.fn().mockImplementation(() => ({
  get: (key) => mockValues.get(key),
  set: (key, value) => mockValues.set(key, value)
})));

jest.mock('../utils/encryption', () => ({
  encryptString: (value) => `$01:${Buffer.from(value).toString('base64')}`,
  decryptString: jest.fn((value) => Buffer.from(value.slice(4), 'base64').toString())
}));

describe('file store key', () => {
  let getFileStoreKey;
  let encryption;

  beforeEach(() => {
    jest.resetModules();
    mockValues.clear();
    ({ getFileStoreKey } = require('./file-store-key'));
    encryption = require('../utils/encryption');
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => console.error.mockRestore());

  it('creates a 32 byte key once and keeps using it', () => {
    const first = getFileStoreKey();

    expect(first).toHaveLength(32);
    expect(getFileStoreKey().equals(first)).toBe(true);
  });

  it('stores the key wrapped, never as it is', () => {
    const key = getFileStoreKey();

    expect(mockValues.get('key')).toMatch(/^\$01:/);
    expect(mockValues.get('key')).not.toContain(key.toString('hex'));
  });

  it('replaces a key it can no longer unwrap', () => {
    const first = getFileStoreKey();
    encryption.decryptString.mockImplementationOnce(() => {
      throw new Error('keychain changed');
    });

    const second = getFileStoreKey();

    expect(second).toHaveLength(32);
    expect(second.equals(first)).toBe(false);
    expect(getFileStoreKey().equals(second)).toBe(true);
  });

  it('replaces a stored value that is not a key', () => {
    mockValues.set('key', `$01:${Buffer.from('too-short').toString('base64')}`);

    expect(getFileStoreKey()).toHaveLength(32);
  });
});
