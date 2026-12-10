import React, { useRef, useState } from 'react';

const WIDTH = 600;
const HEIGHT = 150;
const PAD_TOP = 34;

const formatTime = (seconds) => {
  if (seconds < 60) return `${seconds}s`;
  const minutes = seconds / 60;
  return Number.isInteger(minutes) ? `${minutes} min${minutes === 1 ? '' : 's'}` : `${Math.floor(minutes)}m ${seconds % 60}s`;
};

// A small tag-shaped handle, like Postman's segment markers.
const MarkerHandle = () => (
  <svg width="16" height="20" viewBox="0 0 16 20" aria-hidden="true">
    <path d="M2 1h12a1 1 0 0 1 1 1v11l-7 6-7-6V2a1 1 0 0 1 1-1z" className="marker-shape" />
    <path d="M5 6h6M5 9h6M5 12h6" className="marker-lines" />
  </svg>
);

/**
 * Users over time for the chosen profile, with draggable markers where a
 * segment starts or ends (when the ramp starts, when the spike tops out…).
 * Markers move in whole seconds and can't pass their neighbours. Arrow keys
 * move a focused marker by one second (Shift: ten).
 */
const ProfilePreview = ({ points, note, unit = 'VUs', markers = [], durationSec, onMarkerChange, disabled = false, markerLabels = [] }) => {
  const areaRef = useRef(null);
  const [dragging, setDragging] = useState(null);

  if (!points) {
    return (
      <div className="profile-preview flex items-center justify-center text-xs text-muted" data-testid="load-test-preview">
        {note}
      </div>
    );
  }

  const maxTime = Math.max(1, durationSec || Math.max(...points.map(([time]) => time)));
  const maxUsers = Math.max(1, ...points.map(([, users]) => users));
  const x = (time) => (time / maxTime) * WIDTH;
  const y = (users) => PAD_TOP + (1 - users / maxUsers) * (HEIGHT - PAD_TOP);
  const line = points.map(([time, users]) => `${x(time)},${y(users)}`).join(' ');
  const area = `0,${HEIGHT} ${line} ${WIDTH},${HEIGHT}`;

  const clampMarker = (index, seconds) => {
    const low = index ? markers[index - 1] : 0;
    const high = index < markers.length - 1 ? markers[index + 1] : maxTime;
    return Math.min(high, Math.max(low, Math.round(seconds)));
  };

  const move = (index, seconds) => {
    if (!onMarkerChange) return;
    const next = clampMarker(index, seconds);
    if (next !== markers[index]) onMarkerChange(index, next);
  };

  const secondsAt = (clientX) => {
    const bounds = areaRef.current.getBoundingClientRect();
    return ((clientX - bounds.left) / Math.max(1, bounds.width)) * maxTime;
  };

  return (
    <div className="profile-preview" data-testid="load-test-preview">
      <div ref={areaRef} className="preview-area-box relative">
        <span className="preview-max-label">{maxUsers.toLocaleString()} {unit}</span>
        <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none" className="w-full block" style={{ height: HEIGHT }} role="img" aria-label={`Up to ${maxUsers} ${unit === 'VUs' ? 'virtual users' : 'requests per second'} over ${formatTime(maxTime)}`}>
          <polygon points={area} className="preview-area" />
          <polyline points={line} className="preview-line" fill="none" vectorEffect="non-scaling-stroke" />
          {markers.map((seconds, index) => (
            <line key={index} x1={x(seconds)} x2={x(seconds)} y1={18} y2={HEIGHT} className="preview-marker-line" vectorEffect="non-scaling-stroke" />
          ))}
        </svg>
        {markers.map((seconds, index) => (
          <button
            key={index}
            type="button"
            className={`preview-marker ${dragging === index ? 'is-dragging' : ''}`}
            style={{ left: `${(seconds / maxTime) * 100}%` }}
            disabled={disabled}
            title={`${markerLabels[index] || 'Marker'}: ${formatTime(seconds)} (drag, or use the arrow keys)`}
            aria-label={`${markerLabels[index] || 'Marker'} at ${formatTime(seconds)}`}
            data-testid={`load-test-marker-${index}`}
            onPointerDown={(event) => {
              if (disabled) return;
              event.currentTarget.setPointerCapture?.(event.pointerId);
              setDragging(index);
            }}
            onPointerMove={(event) => {
              if (dragging === index) move(index, secondsAt(event.clientX));
            }}
            onPointerUp={() => setDragging(null)}
            onPointerCancel={() => setDragging(null)}
            onKeyDown={(event) => {
              const step = event.shiftKey ? 10 : 1;
              if (event.key === 'ArrowLeft') {
                event.preventDefault();
                move(index, seconds - step);
              } else if (event.key === 'ArrowRight') {
                event.preventDefault();
                move(index, seconds + step);
              }
            }}
          >
            <MarkerHandle />
          </button>
        ))}
      </div>
      <div className="flex justify-between text-xs text-muted mt-1">
        <span>0</span>
        <span>{formatTime(maxTime)}</span>
      </div>
    </div>
  );
};

export default ProfilePreview;
