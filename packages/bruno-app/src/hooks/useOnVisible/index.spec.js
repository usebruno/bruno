import { renderHook } from '@testing-library/react';
import useOnVisible from './index';

describe('useOnVisible', () => {
  let observers;

  beforeEach(() => {
    observers = [];
    window.IntersectionObserver = jest.fn((callback) => {
      const observer = { callback, observe: jest.fn(), disconnect: jest.fn() };
      observers.push(observer);
      return observer;
    });
  });

  afterEach(() => {
    delete window.IntersectionObserver;
  });

  const node = document.createElement('div');

  it('calls back when the element comes into view', () => {
    const onVisible = jest.fn();
    renderHook(() => useOnVisible({ current: node }, onVisible, true));

    observers[0].callback([{ isIntersecting: false }]);
    expect(onVisible).not.toHaveBeenCalled();

    observers[0].callback([{ isIntersecting: true }]);
    expect(onVisible).toHaveBeenCalledTimes(1);
    expect(observers[0].observe).toHaveBeenCalledWith(node);
  });

  it('does not watch while disabled, and stops watching on unmount', () => {
    const { rerender, unmount } = renderHook(({ enabled }) => useOnVisible({ current: node }, jest.fn(), enabled), {
      initialProps: { enabled: false }
    });
    expect(observers).toHaveLength(0);

    rerender({ enabled: true });
    unmount();

    expect(observers[0].disconnect).toHaveBeenCalled();
  });
});
