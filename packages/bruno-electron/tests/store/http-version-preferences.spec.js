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

const { getPreferences, savePreferences } = require('../../src/store/preferences');

describe('HTTP version preference', () => {
  beforeEach(() => {
    mockStoreData = {};
  });

  it('saves a known HTTP version', async () => {
    const preferences = getPreferences();
    preferences.request.httpVersion = 'http2';

    await savePreferences(preferences);

    expect(getPreferences().request.httpVersion).toBe('http2');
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
});
