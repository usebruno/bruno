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

  // Positive: first write hits the quota, clearing persisted:: keys frees space and the retry succeeds
  it('clears persisted:: keys and retries the write on QuotaExceededError', () => {
    localStorage.setItem('persisted::tab-1', 'data');
    localStorage.setItem('persisted::tab-2', 'data');
    localStorage.setItem('bruno.preference', 'keep-me');

    const setItemSpy = jest
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementationOnce(() => {
        throw new DOMException('Storage quota exceeded', 'QuotaExceededError');
      });
    expect(setLocalStorageValue('bruno.theme', 'dark')).toBe(true);

    expect(setItemSpy).toHaveBeenCalledTimes(2);
    expect(localStorage.getItem('bruno.theme')).toBe('dark');

    expect(localStorage.getItem('persisted::tab-1')).toBeNull();
    expect(localStorage.getItem('persisted::tab-2')).toBeNull();
    expect(localStorage.getItem('bruno.preference')).toBe('keep-me');
  });
});
