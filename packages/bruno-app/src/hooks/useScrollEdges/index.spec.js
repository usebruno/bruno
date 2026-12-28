import { renderHook } from '@testing-library/react';
import useScrollEdges from './index';

const scrollable = ({ scrollTop, scrollHeight = 1000, clientHeight = 200 }) => {
  const node = document.createElement('div');
  Object.defineProperty(node, 'scrollHeight', { configurable: true, value: scrollHeight });
  Object.defineProperty(node, 'clientHeight', { configurable: true, value: clientHeight });
  node.scrollTop = scrollTop;
  return node;
};

const scrollTo = (node, scrollTop) => {
  node.scrollTop = scrollTop;
  node.dispatchEvent(new Event('scroll'));
};

describe('useScrollEdges', () => {
  it('calls back when the list is scrolled within the margin of the top', () => {
    const node = scrollable({ scrollTop: 500 });
    const onReachTop = jest.fn();
    renderHook(() => useScrollEdges({ current: node }, { margin: 100, onReachTop, enabled: true }));
    expect(onReachTop).not.toHaveBeenCalled();

    scrollTo(node, 300);
    expect(onReachTop).not.toHaveBeenCalled();

    scrollTo(node, 80);
    expect(onReachTop).toHaveBeenCalledTimes(1);
  });

  it('calls back when the list is scrolled within the margin of the bottom', () => {
    const node = scrollable({ scrollTop: 0 });
    const onReachBottom = jest.fn();
    renderHook(() => useScrollEdges({ current: node }, { margin: 100, onReachBottom, enabled: true }));

    scrollTo(node, 650);
    expect(onReachBottom).not.toHaveBeenCalled();

    scrollTo(node, 720);
    expect(onReachBottom).toHaveBeenCalledTimes(1);
  });

  it('checks the edges when it renders, so a list that does not fill its view keeps loading', () => {
    const node = scrollable({ scrollTop: 0, scrollHeight: 150, clientHeight: 200 });
    const onReachBottom = jest.fn();
    const { rerender } = renderHook(() => useScrollEdges({ current: node }, { margin: 100, onReachBottom, enabled: true }));
    expect(onReachBottom).toHaveBeenCalledTimes(1);

    rerender();

    expect(onReachBottom).toHaveBeenCalledTimes(2);
  });

  it('does nothing while disabled', () => {
    const node = scrollable({ scrollTop: 0 });
    const onReachTop = jest.fn();
    renderHook(() => useScrollEdges({ current: node }, { margin: 100, onReachTop, enabled: false }));

    scrollTo(node, 0);

    expect(onReachTop).not.toHaveBeenCalled();
  });

  it('stops listening when it unmounts', () => {
    const node = scrollable({ scrollTop: 500 });
    const onReachTop = jest.fn();
    const { unmount } = renderHook(() => useScrollEdges({ current: node }, { margin: 100, onReachTop, enabled: true }));

    unmount();
    scrollTo(node, 0);

    expect(onReachTop).not.toHaveBeenCalled();
  });
});
