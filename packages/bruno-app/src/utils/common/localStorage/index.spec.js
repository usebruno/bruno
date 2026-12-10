import { setLocalStorageValue } from './index';

describe('setLocalStorageValue', () => {
  const cleanupKeys = ['persisted::tab-1::filler', 'bruno.graphqlSchema.abc', 'bruno.grpc.reflectionCache', 'bruno.grpc.protofileCache'];

  beforeEach(() => {
    cleanupKeys.forEach((key) => localStorage.setItem(key, 'cached'));
    jest.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
    localStorage.clear();
  });

  // Positive: storage has space, so the write succeeds directly and no cleanup runs
  it('writes the value on the first try without clearing any keys', () => {
    const setItemSpy = jest.spyOn(Storage.prototype, 'setItem');

    expect(setLocalStorageValue('bruno.theme', 'dark')).toBe(true);
    expect(setItemSpy).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem('bruno.theme')).toBe('dark');
    cleanupKeys.forEach((key) => expect(localStorage.getItem(key)).toBe('cached'));
  });

  // Negative: only QuotaExceededError may trigger cleanup, any other error fails without touching stored keys
  it('returns false without clearing any keys when setItem throws an error other than QuotaExceededError', () => {
    const setItemSpy = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Access denied', 'SecurityError');
    });

    expect(setLocalStorageValue('bruno.theme', 'dark')).toBe(false);
    expect(setItemSpy).toHaveBeenCalledTimes(1);
    cleanupKeys.forEach((key) => expect(localStorage.getItem(key)).toBe('cached'));
  });

  // Negative: storage stays full after every cleanup step, so all prefixes are cleared and the write gives up
  it('clears every cleanup key and returns false when setItem always throws QuotaExceededError', () => {
    const setItemSpy = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError');
    });

    expect(setLocalStorageValue('bruno.theme', 'dark')).toBe(false);
    expect(setItemSpy).toHaveBeenCalledTimes(1 + cleanupKeys.length);
    expect(localStorage.length).toBe(0);
  });

  // Real quota, no mock: fails if the thrown error's name stops matching QuotaExceededError
  it('clears persisted:: keys and retries the write when localStorage throws QuotaExceededError', () => {
    const value = 'x'.repeat(1_000_000);
    for (let i = 0; i < 4; i++) {
      localStorage.setItem(`persisted::tab-${i}::filler`, value);
    }

    let quotaError;
    try {
      localStorage.setItem('bruno.probe', value);
    } catch (error) {
      quotaError = error;
    }
    expect(quotaError?.name).toBe('QuotaExceededError');

    expect(setLocalStorageValue('bruno.theme', value)).toBe(true);
    expect(localStorage.getItem('bruno.theme')).toBe(value);
    expect(Object.keys(localStorage).filter((key) => key.startsWith('persisted::'))).toEqual([]);
  });
});
