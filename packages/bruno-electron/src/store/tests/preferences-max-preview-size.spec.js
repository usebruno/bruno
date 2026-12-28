const mockPreferencesFile = {};

jest.mock('electron-store', () => {
  const { get, has, set } = jest.requireActual('lodash');
  const clone = (value) => JSON.parse(JSON.stringify(value));
  return jest.fn().mockImplementation(() => ({
    get: (key, defaultValue) => (has(mockPreferencesFile, key) ? clone(get(mockPreferencesFile, key)) : defaultValue),
    set: (key, value) => set(mockPreferencesFile, key, clone(value))
  }));
});

const { getPreferences, savePreferences } = require('../preferences');

const storeSize = (maxPreviewSizeMB) => {
  mockPreferencesFile.preferences = { response: { maxPreviewSizeMB } };
};

describe('max preview size preference', () => {
  beforeEach(() => {
    Object.keys(mockPreferencesFile).forEach((key) => delete mockPreferencesFile[key]);
  });

  it('defaults to 10', () => {
    expect(getPreferences().response.maxPreviewSizeMB).toBe(10);
  });

  it.each([3, 500])('loads a stored size of %p', (size) => {
    storeSize(size);

    expect(getPreferences().response.maxPreviewSizeMB).toBe(size);
  });

  it('caps a stored size over 500 MB at 500', () => {
    storeSize(2048);

    expect(getPreferences().response.maxPreviewSizeMB).toBe(500);
  });

  it.each([null, '', 'abc', 0, -5])('loads 10 when the stored size is %p', (size) => {
    storeSize(size);

    expect(getPreferences().response.maxPreviewSizeMB).toBe(10);
  });

  it('saves other preferences when the stored size is invalid', async () => {
    storeSize('abc');

    await savePreferences({ ...getPreferences(), display: { zoom: 1 } });

    expect(mockPreferencesFile.preferences.display.zoom).toBe(1);
  });
});
