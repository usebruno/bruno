import { useCallback, useEffect, useRef, useState } from 'react';
import { useDragResize } from 'hooks/useDragResize';
import { COLUMN_RESIZE_CURSOR_CLASS } from 'hooks/useResizableColumns';
import {
  ENVIRONMENTS_SIDEBAR_WIDTH_KEY,
  getLocalStorageValue,
  setLocalStorageValue
} from 'utils/common/localStorage';

export const DEFAULT_ENVIRONMENTS_SIDEBAR_WIDTH = 280;
export const MIN_ENVIRONMENTS_SIDEBAR_WIDTH = 200;
export const MIN_ENVIRONMENTS_DETAIL_WIDTH = 360;

const readSavedWidth = () =>
  getLocalStorageValue(ENVIRONMENTS_SIDEBAR_WIDTH_KEY, DEFAULT_ENVIRONMENTS_SIDEBAR_WIDTH, (value) => {
    const parsed = parseInt(value, 10);
    return Number.isFinite(parsed) && parsed >= MIN_ENVIRONMENTS_SIDEBAR_WIDTH
      ? parsed
      : DEFAULT_ENVIRONMENTS_SIDEBAR_WIDTH;
  });

export const useEnvironmentsSidebarWidth = () => {
  const containerRef = useRef(null);
  const [sidebarWidth, setSidebarWidth] = useState(readSavedWidth);

  const handleWidthChange = useCallback((nextWidth) => {
    const resolved = Math.round(nextWidth ?? DEFAULT_ENVIRONMENTS_SIDEBAR_WIDTH);
    setSidebarWidth(resolved);
    setLocalStorageValue(ENVIRONMENTS_SIDEBAR_WIDTH_KEY, String(resolved));
  }, []);

  const { dragging, dragWidth, dragbarProps } = useDragResize({
    containerRef,
    width: sidebarWidth,
    onWidthChange: handleWidthChange,
    minLeft: MIN_ENVIRONMENTS_SIDEBAR_WIDTH,
    minRight: MIN_ENVIRONMENTS_DETAIL_WIDTH
  });

  useEffect(() => {
    if (!dragging) return;
    document.body.classList.add(COLUMN_RESIZE_CURSOR_CLASS);
    return () => {
      document.body.classList.remove(COLUMN_RESIZE_CURSOR_CLASS);
    };
  }, [dragging]);

  return {
    containerRef,
    sidebarWidth: dragging && dragWidth !== null ? dragWidth : sidebarWidth,
    dragging,
    dragbarProps
  };
};
