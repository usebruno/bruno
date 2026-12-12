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

describe('recent tab navigation preference', () => {
  beforeEach(() => {
    Object.keys(mockPreferencesFile).forEach((key) => delete mockPreferencesFile[key]);
  });

  it('is disabled for new and existing users without the preference', () => {
    expect(getPreferences().general.cycleTabsInRecentlyUsedOrder).toBe(false);
    mockPreferencesFile.preferences = { general: { defaultLocation: '/collections' } };
    expect(getPreferences().general.cycleTabsInRecentlyUsedOrder).toBe(false);
  });

  it.each([true, false])('persists the preference set to %p', async (enabled) => {
    const preferences = getPreferences();
    await savePreferences({
      ...preferences,
      general: { ...preferences.general, cycleTabsInRecentlyUsedOrder: enabled }
    });
    expect(getPreferences().general.cycleTabsInRecentlyUsedOrder).toBe(enabled);
  });
});
