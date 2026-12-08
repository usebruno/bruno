import { Page } from '../playwright';

/**
 * Fill the renderer's localStorage with `<keyPrefix><n>` filler keys until it is completely full.
 * Writes descending value sizes until each one hits the quota, then grows the last filler one
 * character at a time so not even a single extra character fits.
 * @param page - The page object
 * @param keyPrefix - Prefix of every filler key
 * @returns The number of filler keys written
 */
export const fillLocalStorage = async (page: Page, keyPrefix: string): Promise<number> => {
  return page.evaluate((prefix) => {
    let i = 0;
    let written = 0;
    let lastKey: string | null = null;
    for (const size of [1 << 20, 1 << 16, 1 << 12, 1 << 8, 16, 1]) {
      const value = 'x'.repeat(size);
      try {
        while (true) {
          const key = prefix + i++;
          localStorage.setItem(key, value);
          lastKey = key;
          written++;
        }
      } catch {}
    }
    if (lastKey) {
      try {
        for (let n = 0; n < 1_000_000; n++) {
          localStorage.setItem(lastKey, localStorage.getItem(lastKey) + 'x');
        }
      } catch {}
    }
    return written;
  }, keyPrefix);
};

/**
 * Try one write to localStorage and undo it on success.
 * @param page - The page object
 * @param key - Key to write
 * @param value - Value to write
 * @returns The thrown error's name, or null when the write fit
 */
export const tryLocalStorageWrite = async (page: Page, key: string, value: string): Promise<string | null> => {
  return page.evaluate(([k, v]) => {
    try {
      localStorage.setItem(k, v);
      localStorage.removeItem(k);
      return null;
    } catch (error) {
      return (error as Error).name;
    }
  }, [key, value]);
};

/**
 * List localStorage keys that start with a prefix.
 * @param page - The page object
 * @param keyPrefix - Prefix to match
 * @returns The matching keys
 */
export const listLocalStorageKeys = async (page: Page, keyPrefix: string): Promise<string[]> => {
  return page.evaluate((prefix) => Object.keys(localStorage).filter((key) => key.startsWith(prefix)), keyPrefix);
};

/**
 * Read the value of every localStorage key that contains a fragment.
 * @param page - The page object
 * @param keyFragment - Text the key must contain
 * @returns The values of the matching keys
 */
export const readLocalStorageValuesByKeyFragment = async (page: Page, keyFragment: string): Promise<string[]> => {
  return page.evaluate(
    (fragment) => Object.keys(localStorage).filter((key) => key.includes(fragment)).map((key) => localStorage.getItem(key) as string),
    keyFragment
  );
};

/**
 * Read one localStorage value.
 * @param page - The page object
 * @param key - Key to read
 * @returns The stored value, or null when missing
 */
export const readLocalStorageValue = async (page: Page, key: string): Promise<string | null> => {
  return page.evaluate((k) => localStorage.getItem(k), key);
};

/**
 * Write localStorage entries directly, bypassing the app.
 * @param page - The page object
 * @param entries - Key/value pairs to write
 */
export const writeLocalStorageEntries = async (page: Page, entries: Record<string, string>) => {
  await page.evaluate((values) => {
    Object.entries(values).forEach(([key, value]) => localStorage.setItem(key, value));
  }, entries);
};

/**
 * Remove every localStorage key that starts with a prefix.
 * @param page - The page object
 * @param keyPrefix - Prefix to match
 */
export const removeLocalStorageKeys = async (page: Page, keyPrefix: string) => {
  await page.evaluate((prefix) => {
    Object.keys(localStorage)
      .filter((key) => key.startsWith(prefix))
      .forEach((key) => localStorage.removeItem(key));
  }, keyPrefix);
};
