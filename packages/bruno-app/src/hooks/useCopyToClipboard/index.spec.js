import { act, renderHook } from '@testing-library/react';
import useCopyToClipboard from './index';

describe('useCopyToClipboard', () => {
  const clipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');

  beforeEach(() => {
    jest.useFakeTimers();
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: jest.fn().mockResolvedValue(undefined) }
    });
  });

  afterEach(() => {
    jest.useRealTimers();
    if (clipboard) {
      Object.defineProperty(navigator, 'clipboard', clipboard);
    } else {
      delete navigator.clipboard;
    }
  });

  it('keeps feedback visible for the full delay after the latest successful copy', async () => {
    const { result } = renderHook(() => useCopyToClipboard(1500));

    await act(() => result.current.copyToClipboard('first'));
    act(() => jest.advanceTimersByTime(1000));
    await act(() => result.current.copyToClipboard('second'));

    act(() => jest.advanceTimersByTime(1499));
    expect(result.current.copied).toBe(true);
    act(() => jest.advanceTimersByTime(1));
    expect(result.current.copied).toBe(false);
  });

  it('clears the pending reset when unmounted after repeated copies', async () => {
    const { result, unmount } = renderHook(() => useCopyToClipboard());
    await act(() => result.current.copyToClipboard('first'));
    await act(() => result.current.copyToClipboard('second'));

    unmount();
    jest.runAllTicks();
    expect(jest.getTimerCount()).toBe(0);
  });
});
