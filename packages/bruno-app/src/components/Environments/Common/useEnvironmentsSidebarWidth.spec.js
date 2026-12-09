const { describe, it, expect, beforeEach, afterEach, jest } = require('@jest/globals');
import { renderHook, act } from '@testing-library/react';
import { ENVIRONMENTS_SIDEBAR_WIDTH_KEY } from 'utils/common/localStorage';
import { COLUMN_RESIZE_CURSOR_CLASS } from 'hooks/useResizableColumns';
import {
  DEFAULT_ENVIRONMENTS_SIDEBAR_WIDTH,
  MIN_ENVIRONMENTS_SIDEBAR_WIDTH,
  MIN_ENVIRONMENTS_DETAIL_WIDTH,
  useEnvironmentsSidebarWidth
} from './useEnvironmentsSidebarWidth';

const CONTAINER_WIDTH = 1000;

const attachMockContainer = (result, width = CONTAINER_WIDTH) => {
  const el = document.createElement('div');
  el.getBoundingClientRect = jest.fn(() => ({
    left: 0,
    top: 0,
    width,
    height: 600,
    right: width,
    bottom: 600,
    x: 0,
    y: 0
  }));
  result.current.containerRef.current = el;
  return el;
};

const fireMouse = (type, clientX) => {
  act(() => {
    document.dispatchEvent(new MouseEvent(type, { clientX, bubbles: true }));
  });
};

describe('useEnvironmentsSidebarWidth', () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.body.classList.remove(COLUMN_RESIZE_CURSOR_CLASS);
    global.ResizeObserver = jest.fn().mockImplementation(() => ({
      observe: jest.fn(),
      disconnect: jest.fn()
    }));
  });

  afterEach(() => {
    delete global.ResizeObserver;
    document.body.classList.remove(COLUMN_RESIZE_CURSOR_CLASS);
  });

  it('uses the default width when nothing is stored in localStorage', () => {
    const { result } = renderHook(() => useEnvironmentsSidebarWidth());
    expect(result.current.sidebarWidth).toBe(DEFAULT_ENVIRONMENTS_SIDEBAR_WIDTH);
    expect(result.current.dragging).toBe(false);
  });

  it('restores a valid persisted width from localStorage', () => {
    window.localStorage.setItem(ENVIRONMENTS_SIDEBAR_WIDTH_KEY, '360');
    const { result } = renderHook(() => useEnvironmentsSidebarWidth());
    expect(result.current.sidebarWidth).toBe(360);
  });

  it('falls back to default width when localStorage contains invalid or too-narrow values', () => {
    window.localStorage.setItem(ENVIRONMENTS_SIDEBAR_WIDTH_KEY, 'not-a-number');
    const { result: invalidResult } = renderHook(() => useEnvironmentsSidebarWidth());
    expect(invalidResult.current.sidebarWidth).toBe(DEFAULT_ENVIRONMENTS_SIDEBAR_WIDTH);

    window.localStorage.setItem(ENVIRONMENTS_SIDEBAR_WIDTH_KEY, String(MIN_ENVIRONMENTS_SIDEBAR_WIDTH - 10));
    const { result: narrowResult } = renderHook(() => useEnvironmentsSidebarWidth());
    expect(narrowResult.current.sidebarWidth).toBe(DEFAULT_ENVIRONMENTS_SIDEBAR_WIDTH);
  });

  it('resizes while dragging, toggles resize cursor class, and persists final width on mouseup', () => {
    const { result } = renderHook(() => useEnvironmentsSidebarWidth());
    attachMockContainer(result);

    act(() => {
      result.current.dragbarProps.onMouseDown({ preventDefault: jest.fn() });
    });

    expect(result.current.dragging).toBe(true);
    expect(document.body.classList.contains(COLUMN_RESIZE_CURSOR_CLASS)).toBe(true);

    fireMouse('mousemove', 420);
    expect(result.current.sidebarWidth).toBe(420);

    fireMouse('mouseup', 420);
    expect(result.current.dragging).toBe(false);
    expect(result.current.sidebarWidth).toBe(420);
    expect(document.body.classList.contains(COLUMN_RESIZE_CURSOR_CLASS)).toBe(false);
    expect(window.localStorage.getItem(ENVIRONMENTS_SIDEBAR_WIDTH_KEY)).toBe('420');
  });

  it('clamps dragged width to minLeft and containerWidth - minRight', () => {
    const { result } = renderHook(() => useEnvironmentsSidebarWidth());
    attachMockContainer(result, CONTAINER_WIDTH);

    act(() => {
      result.current.dragbarProps.onMouseDown({ preventDefault: jest.fn() });
    });

    fireMouse('mousemove', 50);
    expect(result.current.sidebarWidth).toBe(MIN_ENVIRONMENTS_SIDEBAR_WIDTH);

    fireMouse('mousemove', 900);
    expect(result.current.sidebarWidth).toBe(CONTAINER_WIDTH - MIN_ENVIRONMENTS_DETAIL_WIDTH);

    fireMouse('mouseup', 900);
    expect(window.localStorage.getItem(ENVIRONMENTS_SIDEBAR_WIDTH_KEY)).toBe(
      String(CONTAINER_WIDTH - MIN_ENVIRONMENTS_DETAIL_WIDTH)
    );
  });

  it('resets width to default on double-click and persists it', () => {
    window.localStorage.setItem(ENVIRONMENTS_SIDEBAR_WIDTH_KEY, '420');
    const { result } = renderHook(() => useEnvironmentsSidebarWidth());
    expect(result.current.sidebarWidth).toBe(420);

    act(() => {
      result.current.dragbarProps.onDoubleClick({ preventDefault: jest.fn() });
    });

    expect(result.current.sidebarWidth).toBe(DEFAULT_ENVIRONMENTS_SIDEBAR_WIDTH);
    expect(window.localStorage.getItem(ENVIRONMENTS_SIDEBAR_WIDTH_KEY)).toBe(
      String(DEFAULT_ENVIRONMENTS_SIDEBAR_WIDTH)
    );
  });

  it('cleans up body resize cursor class if unmounted mid-drag', () => {
    const { result, unmount } = renderHook(() => useEnvironmentsSidebarWidth());
    attachMockContainer(result);

    act(() => {
      result.current.dragbarProps.onMouseDown({ preventDefault: jest.fn() });
    });

    expect(document.body.classList.contains(COLUMN_RESIZE_CURSOR_CLASS)).toBe(true);
    unmount();
    expect(document.body.classList.contains(COLUMN_RESIZE_CURSOR_CLASS)).toBe(false);
  });
});
