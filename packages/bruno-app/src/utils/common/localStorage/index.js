export const SIDEBAR_WIDTH_KEY = 'bruno.leftSidebarWidth';
export const SIDEBAR_COLLAPSED_KEY = 'bruno.sidebarCollapsed';

const QUOTA_CLEANUP_KEY_PREFIXES = ['persisted::', 'bruno.graphqlSchema.', 'bruno.grpc.reflectionCache', 'bruno.grpc.protofileCache'];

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
      return fallback;
    }
    return parse ? parse(stored) : stored;
  } catch (error) {
    console.warn(`Failed to read localStorage key "${key}"`, error);
    return fallback;
  }
};

export const removeLocalStorageValue = (key) => {
  try {
    localStorage.removeItem(key);
  } catch (error) {
    console.warn(`Failed to remove localStorage key "${key}"`, error);
  }
};

export const getLocalStorageKeys = () => {
  try {
    return Object.keys(localStorage);
  } catch (error) {
    console.warn('Failed to list localStorage keys', error);
    return [];
  }
};

export const removeLocalStorageKeysByPrefix = (prefix) => {
  getLocalStorageKeys()
    .filter((key) => key.startsWith(prefix))
    .forEach((key) => removeLocalStorageValue(key));
};

const retryLocalStorageWrite = (key, value, error) => {
  for (const prefix of QUOTA_CLEANUP_KEY_PREFIXES) {
    removeLocalStorageKeysByPrefix(prefix);
    try {
      localStorage.setItem(key, value);
      return true;
    } catch (retryError) {
      if (!isQuotaExceededError(retryError)) {
        console.warn(`Failed to write localStorage key "${key}"`, retryError);
        return false;
      }
    }
  }
  console.warn(`localStorage is full; could not write key "${key}"`, error);
  return false;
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
    return true;
  } catch (error) {
    if (!isQuotaExceededError(error)) {
      console.warn(`Failed to write localStorage key "${key}"`, error);
      return false;
    }
    return retryLocalStorageWrite(key, value, error);
  }
};
