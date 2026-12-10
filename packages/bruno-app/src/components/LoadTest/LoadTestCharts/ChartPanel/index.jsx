import React from 'react';

const PLOT_WIDTH = 1000;
const PLOT_HEIGHT = 100;

// Rounds the axis maximum up to 1, 2 or 5 × a power of ten.
export const niceMax = (value) => {
  if (!(value > 0)) return 1;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  const normalized = value / magnitude;
  const step = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10;
  return step * magnitude;
};

export const xForIndex = (index, count) => (count > 1 ? (index / (count - 1)) * PLOT_WIDTH : PLOT_WIDTH / 2);

// Builds an SVG path, breaking the line where a second has no value.
const buildPath = (values, axisMax) => {
  let path = '';
  let penDown = false;
  values.forEach((value, index) => {
    if (value === null || value === undefined) {
      penDown = false;
      return;
    }
    const x = xForIndex(index, values.length);
    const y = PLOT_HEIGHT - (Math.min(value, axisMax) / axisMax) * PLOT_HEIGHT;
    path += `${penDown ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)} `;
    penDown = true;
  });
  return path.trim();
};

/**
 * One measure over time, on its own axis. Panels share the x axis (seconds)
 * and the hovered second, so the crosshair lines up across all of them.
 */
const X_TICKS = [0, 0.25, 0.5, 0.75, 1];

const ChartPanel = ({ title, values, lastSecond, formatValue, referenceValue, referenceLabel, hoverIndex, onHover, testId }) => {
  const present = values.filter((value) => value !== null && value !== undefined);
  const peak = present.length ? Math.max(...present) : null;
  // A limit far above the data would flatten the line, so it is only drawn when
  // it is within reach of the values; otherwise it is named in the header.
  const showReference = referenceValue > 0 && referenceValue <= Math.max(peak || 0, 0) * 3;
  const axisMax = niceMax(Math.max(peak || 0, showReference ? referenceValue : 0));
  const hoverValue = hoverIndex !== null ? values[hoverIndex] : null;
  const latest = present.length ? present[present.length - 1] : null;

  const handlePointer = (event) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    const fraction = Math.min(1, Math.max(0, (event.clientX - bounds.left) / bounds.width));
    onHover(Math.round(fraction * (values.length - 1)));
  };

  return (
    <div className="chart-panel" data-testid={testId}>
      <div className="flex items-baseline justify-between mb-1">
        <span className="chart-title">{title}</span>
        <span className="chart-meta">
          {hoverIndex !== null ? `at ${hoverIndex}s: ${formatValue(hoverValue)}` : `latest ${formatValue(latest)} · peak ${formatValue(peak)}`}
          {referenceValue > 0 && !showReference && ` · ${referenceLabel}`}
        </span>
      </div>
      <div className="flex">
        <div className="chart-y-axis">
          <span>{formatValue(axisMax)}</span>
          <span>{formatValue(axisMax / 2)}</span>
          <span>{formatValue(0)}</span>
        </div>
        <div
          className="chart-plot"
          onMouseMove={handlePointer}
          onMouseLeave={() => onHover(null)}
        >
          <svg viewBox={`0 0 ${PLOT_WIDTH} ${PLOT_HEIGHT}`} preserveAspectRatio="none" className="chart-svg" aria-hidden="true">
            {[0, 0.5, 1].map((fraction) => (
              <line key={fraction} x1="0" x2={PLOT_WIDTH} y1={fraction * PLOT_HEIGHT} y2={fraction * PLOT_HEIGHT} className="chart-grid" vectorEffect="non-scaling-stroke" />
            ))}
            {showReference && (
              <line
                x1="0"
                x2={PLOT_WIDTH}
                y1={PLOT_HEIGHT - (referenceValue / axisMax) * PLOT_HEIGHT}
                y2={PLOT_HEIGHT - (referenceValue / axisMax) * PLOT_HEIGHT}
                className="chart-reference"
                strokeDasharray="6 4"
                vectorEffect="non-scaling-stroke"
              />
            )}
            <path d={buildPath(values, axisMax)} className="chart-series" fill="none" vectorEffect="non-scaling-stroke" />
            {hoverIndex !== null && (
              <line x1={xForIndex(hoverIndex, values.length)} x2={xForIndex(hoverIndex, values.length)} y1="0" y2={PLOT_HEIGHT} className="chart-crosshair" vectorEffect="non-scaling-stroke" />
            )}
          </svg>
          {showReference && (
            <span className="chart-reference-label" style={{ bottom: `${(referenceValue / axisMax) * 100}%` }}>{referenceLabel}</span>
          )}
          {hoverIndex !== null && hoverValue !== null && hoverValue !== undefined && (
            <span
              className="chart-marker"
              style={{
                left: `${(xForIndex(hoverIndex, values.length) / PLOT_WIDTH) * 100}%`,
                bottom: `${(Math.min(hoverValue, axisMax) / axisMax) * 100}%`
              }}
            />
          )}
        </div>
      </div>
      <div className="chart-x-axis">
        {X_TICKS.map((fraction) => (
          <span key={fraction}>{Math.round(fraction * lastSecond)}s</span>
        ))}
      </div>
    </div>
  );
};

export default ChartPanel;
