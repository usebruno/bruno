import { findLeastRecentlyUsedPersistedKey, forgetPersistedKey, markPersistedKeyUsed } from './persisted';

export const SIDEBAR_WIDTH_KEY = 'bruno.leftSidebarWidth';
export const SIDEBAR_COLLAPSED_KEY = 'bruno.sidebarCollapsed';

const isQuotaExceededError = (error) => error?.name === 'QuotaExceededError';

/**
 * Read a value from localStorage with a fallback and optional parsing function.
 * @param {string} key - The localStorage key.
 * @param {*} fallback - The fallback value if key is not found.
 * @param {function} [parse] - The parse function to convert the stored string to the target type.
 * @returns {*} The read value or fallback.
 */
export const getLocalStorageValue = (key, fallback, parse) => {
  try {
    const stored = localStorage.getItem(key);
    if (stored === null) {
      forgetPersistedKey(key);
      return fallback;
    }
    markPersistedKeyUsed(key);
    return parse ? parse(stored) : stored;
  } catch (error) {
    console.warn(`Failed to read localStorage key "${key}"`, error);
    return fallback;
  }
};

export const removeLocalStorageValue = (key) => {
  forgetPersistedKey(key);
  try {
    localStorage.removeItem(key);
  } catch (error) {
    console.warn(`Failed to remove localStorage key "${key}"`, error);
  }
};

/**
 * Write a value to localStorage.
 * @param {string} key - The localStorage key.
 * @param {*} value - The value to store.
 * @returns {boolean} Whether the value was stored.
 */
export const setLocalStorageValue = (key, value) => {
  try {
    localStorage.setItem(key, value);
    markPersistedKeyUsed(key);
    return true;
  } catch (error) {
    if (!isQuotaExceededError(error)) {
      console.warn(`Failed to write localStorage key "${key}"`, error);
      return false;
    }
  }

  const evictableKey = findLeastRecentlyUsedPersistedKey(key);
  if (!evictableKey) {
    console.warn(`localStorage is full; could not write key "${key}"`);
    return false;
  }
  removeLocalStorageValue(evictableKey);
  return setLocalStorageValue(key, value);
};

export const getLocalStorageKeys = () => {
  try {
    return Object.keys(localStorage);
  } catch (error) {
    console.warn('Failed to list localStorage keys', error);
    return [];
  }
};
