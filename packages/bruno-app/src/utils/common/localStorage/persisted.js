export const PERSISTED_KEY_PREFIX = 'persisted::';

const persistedKeysByLastUse = new Set();

export const isPersistedKey = (key) => typeof key === 'string' && key.startsWith(PERSISTED_KEY_PREFIX);

export const markPersistedKeyUsed = (key) => {
  if (!isPersistedKey(key)) return;
  try {
    persistedKeysByLastUse.delete(key);
    persistedKeysByLastUse.add(key);
  } catch (error) {
    console.warn(`Failed to track usage of persisted key "${key}"`, error);
  }
};

export const forgetPersistedKey = (key) => {
  try {
    persistedKeysByLastUse.delete(key);
  } catch (error) {
    console.warn(`Failed to stop tracking persisted key "${key}"`, error);
  }
};

export const findLeastRecentlyUsedPersistedKey = (excludedKey) => {
  try {
    for (const key of persistedKeysByLastUse) {
      if (key !== excludedKey) return key;
    }
  } catch (error) {
    console.warn('Failed to find the least recently used persisted key', error);
  }
  return null;
};
