let mockStoreData = {};

jest.mock('electron-store', () => {
  return jest.fn().mockImplementation(() => {
    return {
      get: (key, fallback) => (key in mockStoreData ? mockStoreData[key] : fallback),
      set: (key, value) => {
        mockStoreData[key] = value;
      }
    };
  });
});

const { getPreferences, savePreferences, preferencesUtil } = require('../../src/store/preferences');

describe('HTTP version preference', () => {
  beforeEach(() => {
    mockStoreData = {};
  });

  it('saves a known HTTP version', async () => {
    const preferences = getPreferences();
    preferences.request.httpVersion = '2';

    await savePreferences(preferences);

    expect(getPreferences().request.httpVersion).toBe('2');
  });

  // A mode added in a later version must not block every save after a downgrade.
  it('keeps saving other preferences when the HTTP version is one this version does not know', async () => {
    mockStoreData['preferences'] = { request: { httpVersion: 'http3' } };
    const preferences = getPreferences();
    preferences.request.timeout = 5000;

    await savePreferences(preferences);

    expect(getPreferences().request.timeout).toBe(5000);
    expect(getPreferences().request.httpVersion).toBe('http3');
  });

  // The Preferences UI shows an unknown value as HTTP/1.1, so requests must use HTTP/1.1 too.
  it('uses HTTP/1.1 for requests when the stored HTTP version is unknown', () => {
    mockStoreData['preferences'] = { request: { httpVersion: 'http3' } };
    expect(preferencesUtil.getHttpVersion()).toBe('1.1');
  });

  it('uses HTTP/1.1 when no HTTP version is saved', () => {
    mockStoreData['preferences'] = { request: {} };
    expect(preferencesUtil.getHttpVersion()).toBe('1.1');
  });

  it('reads the older http1 / http2 values', () => {
    mockStoreData['preferences'] = { request: { httpVersion: 'http2' } };
    expect(preferencesUtil.getHttpVersion()).toBe('2');
    mockStoreData['preferences'] = { request: { httpVersion: 'http1' } };
    expect(preferencesUtil.getHttpVersion()).toBe('1.1');
  });

  it('keeps a saved Auto choice', () => {
    mockStoreData['preferences'] = { request: { httpVersion: 'auto' } };
    expect(preferencesUtil.getHttpVersion()).toBe('auto');
  });

  it('uses the stored HTTP version when it is known', () => {
    mockStoreData['preferences'] = { request: { httpVersion: '1.1' } };
    expect(preferencesUtil.getHttpVersion()).toBe('1.1');
  });
});
