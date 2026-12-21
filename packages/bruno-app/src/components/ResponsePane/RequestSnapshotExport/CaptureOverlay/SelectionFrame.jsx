import React from 'react';

const CORNER_ARM = 22;
const CORNER_THICK = 3;
const EDGE_HIT = 10;

const handleCursor = {
  nw: 'nwse-resize',
  n: 'ns-resize',
  ne: 'nesw-resize',
  e: 'ew-resize',
  se: 'nwse-resize',
  s: 'ns-resize',
  sw: 'nesw-resize',
  w: 'ew-resize'
};

const CornerBracket = ({ corner }) => {
  const white = '#ffffff';
  const arm = CORNER_ARM;
  const t = CORNER_THICK;

  const styles = {
    nw: [
      { left: 0, top: 0, width: arm, height: t },
      { left: 0, top: 0, width: t, height: arm }
    ],
    ne: [
      { right: 0, top: 0, width: arm, height: t },
      { right: 0, top: 0, width: t, height: arm }
    ],
    se: [
      { right: 0, bottom: 0, width: arm, height: t },
      { right: 0, bottom: 0, width: t, height: arm }
    ],
    sw: [
      { left: 0, bottom: 0, width: arm, height: t },
      { left: 0, bottom: 0, width: t, height: arm }
    ]
  };

  return (
    <>
      {styles[corner].map((segment, index) => (
        <div
          key={index}
          style={{
            position: 'absolute',
            backgroundColor: white,
            pointerEvents: 'none',
            boxShadow: '0 0 1px rgba(0,0,0,0.4)',
            ...segment
          }}
        />
      ))}
    </>
  );
};

const edgeHandles = ['n', 'e', 's', 'w'];
const cornerHandles = ['nw', 'ne', 'se', 'sw'];

const edgeStyle = (handle, width, height) => {
  const hit = EDGE_HIT;
  switch (handle) {
    case 'n':
      return { left: CORNER_ARM, top: -hit / 2, width: width - CORNER_ARM * 2, height: hit, cursor: 'ns-resize' };
    case 's':
      return { left: CORNER_ARM, bottom: -hit / 2, width: width - CORNER_ARM * 2, height: hit, cursor: 'ns-resize' };
    case 'e':
      return { right: -hit / 2, top: CORNER_ARM, width: hit, height: height - CORNER_ARM * 2, cursor: 'ew-resize' };
    case 'w':
      return { left: -hit / 2, top: CORNER_ARM, width: hit, height: height - CORNER_ARM * 2, cursor: 'ew-resize' };
    default:
      return {};
  }
};

const cornerHitStyle = (handle, width, height) => {
  const hit = 14;
  switch (handle) {
    case 'nw':
      return { left: -hit / 2, top: -hit / 2, width: hit, height: hit };
    case 'ne':
      return { right: -hit / 2, top: -hit / 2, width: hit, height: hit };
    case 'se':
      return { right: -hit / 2, bottom: -hit / 2, width: hit, height: hit };
    case 'sw':
      return { left: -hit / 2, bottom: -hit / 2, width: hit, height: hit };
    default:
      return {};
  }
};

const SelectionFrame = ({ width, height, onMovePointerDown, onResizePointerDown }) => (
  <div
    style={{
      position: 'fixed',
      boxSizing: 'border-box',
      pointerEvents: 'none'
    }}
  >
    <div
      style={{
        position: 'relative',
        width,
        height,
        boxSizing: 'border-box',
        border: '1px solid rgba(255, 255, 255, 0.85)',
        boxShadow: 'inset 0 0 0 1px rgba(0, 0, 0, 0.15)',
        cursor: 'move',
        pointerEvents: 'auto'
      }}
      onPointerDown={onMovePointerDown}
    >
      {cornerHandles.map((corner) => (
        <CornerBracket key={corner} corner={corner} />
      ))}

      {edgeHandles.map((handle) => (
        <div
          key={handle}
          role="presentation"
          onPointerDown={(event) => onResizePointerDown(event, handle)}
          style={{
            position: 'absolute',
            pointerEvents: 'auto',
            ...edgeStyle(handle, width, height)
          }}
        />
      ))}

      {cornerHandles.map((handle) => (
        <div
          key={`hit-${handle}`}
          role="presentation"
          onPointerDown={(event) => onResizePointerDown(event, handle)}
          style={{
            position: 'absolute',
            pointerEvents: 'auto',
            cursor: handleCursor[handle],
            ...cornerHitStyle(handle, width, height)
          }}
        />
      ))}
    </div>
  </div>
);

export default SelectionFrame;
