import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Drag-to-resize behavior for a side panel.
 *
 * @param {object} options
 * @param {number} options.initialWidth   - Starting width in px
 * @param {number} options.minWidth       - Minimum allowed width in px
 * @param {number} options.maxWidth       - Maximum allowed width in px
 * @param {'left' | 'right'} options.direction - Panel side. 'right' means dragging
 *   left expands the panel; 'left' means dragging right expands it.
 * @param {function} [options.onResizeEnd] - Called with the final width on mouseup
 *
 * @returns {{ width: number, handleDragStart: function }}
 */
export function useResizablePanel({
  initialWidth,
  minWidth,
  maxWidth,
  direction = 'left',
  onResizeEnd,
  syncInitialWidth = false
}) {
  const [width, setWidth] = useState(initialWidth);

  const isDragging = useRef(false);
  const dragStartX = useRef(0);
  const dragStartWidth = useRef(0);
  const currentWidth = useRef(initialWidth);

  const minWidthRef = useRef(minWidth);
  const maxWidthRef = useRef(maxWidth);
  minWidthRef.current = minWidth;
  maxWidthRef.current = maxWidth;

  const clamp = useCallback(
    (w) => Math.min(maxWidthRef.current, Math.max(minWidthRef.current, w)),
    []
  );

  const handleDragStart = (e) => {
    isDragging.current = true;
    dragStartX.current = e.clientX;
    dragStartWidth.current = currentWidth.current;
    e.preventDefault();
  };

  const handleKeyDown = (e) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;

    e.preventDefault();

    let newWidth;

    if (e.key === 'Home') {
      newWidth = minWidthRef.current;
    } else if (e.key === 'End') {
      newWidth = maxWidthRef.current;
    } else {
      const delta = direction === 'right'
        ? (e.key === 'ArrowLeft' ? 10 : -10)
        : (e.key === 'ArrowRight' ? 10 : -10);

      newWidth = clamp(currentWidth.current + delta);
    }

    newWidth = clamp(newWidth);
    currentWidth.current = newWidth;
    setWidth(newWidth);
    if (onResizeEnd) onResizeEnd(newWidth);
  };

  const handleMouseMove = useCallback((e) => {
    if (!isDragging.current) return;
    const delta
      = direction === 'right'
        ? dragStartX.current - e.clientX // drag left = expand
        : e.clientX - dragStartX.current; // drag right = expand
    const newWidth = clamp(dragStartWidth.current + delta);
    currentWidth.current = newWidth;
    setWidth(newWidth);
  }, [clamp, direction]);

  const handleMouseUp = useCallback(() => {
    if (isDragging.current) {
      if (onResizeEnd) onResizeEnd(currentWidth.current);
    }
    isDragging.current = false;
  }, [onResizeEnd]);

  useEffect(() => {
    // Note: tying the events to the document instead of the parent to avoid fast movement
    // from breaking the flow state of dragging
    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };
  }, [handleMouseMove, handleMouseUp]);

  useEffect(() => {
    if (isDragging.current) return;
    setWidth((w) => {
      const clamped = clamp(w);
      currentWidth.current = clamped;
      return clamped;
    });
  }, [minWidth, maxWidth, clamp]);

  useEffect(() => {
    if (!syncInitialWidth || isDragging.current) return;

    const nextWidth = clamp(initialWidth);
    currentWidth.current = nextWidth;
    setWidth(nextWidth);
  }, [initialWidth, syncInitialWidth, clamp]);

  return { width, handleDragStart, handleKeyDown };
}
