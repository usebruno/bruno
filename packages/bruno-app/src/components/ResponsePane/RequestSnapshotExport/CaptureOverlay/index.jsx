import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { IconCamera, IconRefresh, IconX } from '@tabler/icons';
import {
  clampRect,
  getViewportBounds,
  moveRect,
  resizeRectByHandle
} from '../../../../utils/rect';
import SelectionFrame from './SelectionFrame';
import {
  CaptureHighlightButton,
  Toolbar,
  ToolbarActions,
  ToolbarDivider,
  ToolbarIconButton,
  ToolbarReadout
} from './StyledToolbar';

const dimStyle = {
  position: 'fixed',
  backgroundColor: 'rgba(0, 0, 0, 0.45)',
  pointerEvents: 'auto'
};

const CaptureOverlay = ({
  initialRect,
  defaultRect,
  onCapture,
  onCancel
}) => {
  const bounds = useMemo(() => getViewportBounds(), []);
  const [rect, setRect] = useState(() => clampRect(initialRect, bounds));
  const dragRef = useRef(null);

  useEffect(() => {
    setRect(clampRect(initialRect, bounds));
  }, [initialRect, bounds]);

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCancel();
      }
      if (event.key === 'Enter') {
        event.preventDefault();
        onCapture(rect);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onCancel, onCapture, rect]);

  const startPointer = useCallback((event, mode, handle) => {
    event.preventDefault();
    event.stopPropagation();
    const start = {
      x: event.clientX,
      y: event.clientY,
      rect: { ...rect }
    };
    dragRef.current = { mode, handle, start };

    const onPointerMove = (moveEvent) => {
      const drag = dragRef.current;
      if (!drag) {
        return;
      }
      const dx = moveEvent.clientX - drag.start.x;
      const dy = moveEvent.clientY - drag.start.y;
      if (drag.mode === 'move') {
        setRect(moveRect(drag.start.rect, dx, dy, bounds));
      } else {
        setRect(resizeRectByHandle(drag.start.rect, drag.handle, dx, dy, bounds));
      }
    };

    const onPointerUp = () => {
      dragRef.current = null;
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
  }, [bounds, rect]);

  const onReset = () => {
    setRect(clampRect(defaultRect, bounds));
  };

  const { x, y, width, height } = rect;
  const vw = bounds.w;
  const vh = bounds.h;

  const toolbarTop = y + height + 16 + 48 > vh
    ? Math.max(8, y - 56)
    : Math.min(vh - 56, y + height + 12);

  return createPortal(
    <div
      data-testid="request-snapshot-capture-overlay"
      role="dialog"
      aria-modal="true"
      style={{ position: 'fixed', inset: 0, zIndex: 20000 }}
    >
      <div
        style={{ ...dimStyle, left: 0, top: 0, width: vw, height: y }}
        onClick={onCancel}
        aria-hidden
      />
      <div
        style={{ ...dimStyle, left: 0, top: y, width: x, height }}
        onClick={onCancel}
        aria-hidden
      />
      <div
        style={{ ...dimStyle, left: x + width, top: y, width: vw - x - width, height }}
        onClick={onCancel}
        aria-hidden
      />
      <div
        style={{ ...dimStyle, left: 0, top: y + height, width: vw, height: vh - y - height }}
        onClick={onCancel}
        aria-hidden
      />

      <div style={{ position: 'fixed', left: x, top: y }}>
        <SelectionFrame
          width={width}
          height={height}
          onMovePointerDown={(event) => startPointer(event, 'move')}
          onResizePointerDown={(event, handle) => startPointer(event, 'resize', handle)}
        />
      </div>

      <Toolbar style={{ top: toolbarTop }}>
        <ToolbarReadout data-testid="request-snapshot-size-readout">
          {Math.round(width)} × {Math.round(height)}
        </ToolbarReadout>
        <ToolbarDivider aria-hidden />
        <ToolbarActions>
          <ToolbarIconButton
            type="button"
            aria-label="Reset selection"
            title="Reset selection"
            onClick={onReset}
          >
            <IconRefresh size={18} stroke={1.75} />
          </ToolbarIconButton>
          <ToolbarIconButton
            type="button"
            aria-label="Cancel"
            title="Cancel"
            onClick={onCancel}
          >
            <IconX size={18} stroke={1.75} />
          </ToolbarIconButton>
          <CaptureHighlightButton
            type="button"
            data-testid="request-snapshot-capture-confirm"
            aria-label="Capture"
            title="Capture"
            onClick={() => onCapture(rect)}
          >
            <IconCamera size={18} stroke={2} />
          </CaptureHighlightButton>
        </ToolbarActions>
      </Toolbar>
    </div>,
    document.body
  );
};

export default CaptureOverlay;
