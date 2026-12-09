import { setLocalStorageValue } from './index';

describe('setLocalStorageValue', () => {
  afterEach(() => localStorage.clear());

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
