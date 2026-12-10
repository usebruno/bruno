import React, { useEffect, useMemo, useState } from 'react';
import SelectMenu from '../SelectMenu';

/**
 * One chart for the whole run, like Postman's: requests per second, response
 * time, error %, virtual users, and (off by default) this machine's CPU and
 * memory. Three scales: % on the left, response time and requests/s on the
 * right. Filters scope requests/s, response time and error % to one request.
 */

export const RESPONSE_METRICS = [
  { value: 'mean', label: 'Avg. response' },
  { value: 'min', label: 'Min response' },
  { value: 'max', label: 'Max response' },
  { value: 'p99', label: '99th percentile' },
  { value: 'p95', label: '95th percentile' },
  { value: 'p90', label: '90th percentile' }
];

const SERIES = [
  { key: 'rps', label: 'Requests/second', className: 'series-rps', axis: 'rps', defaultOn: true },
  { key: 'latency', label: null, className: 'series-latency', axis: 'ms', defaultOn: true },
  { key: 'errors', label: 'Error %', className: 'series-errors', axis: 'percent', defaultOn: true },
  { key: 'users', label: 'Virtual users', className: 'series-users', axis: 'users', defaultOn: true },
  { key: 'cpu', label: 'CPU %', className: 'series-cpu', axis: 'percent', dotted: true, defaultOn: false },
  { key: 'memory', label: 'Memory %', className: 'series-memory', axis: 'percent', dotted: true, defaultOn: false }
];

const defaultVisibility = () => Object.fromEntries(SERIES.map((series) => [series.key, series.defaultOn]));

const HEIGHT = 300;
const PAD = { top: 16, right: 96, bottom: 28, left: 44 };
const Y_TICKS = 5;

const niceMax = (value) => {
  if (!(value > 0)) return 1;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  const normalized = value / magnitude;
  const step = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10;
  return step * magnitude;
};

const trim = (value) => (value === 0 ? '0' : Math.abs(value) >= 100 ? `${Math.round(value)}` : `${Math.round(value * 10) / 10}`);
const formatValue = (key, value) => {
  if (value === null || value === undefined) return '–';
  if (key === 'latency') return `${trim(value)} ms`;
  if (key === 'users') return `${Math.round(value)} VU`;
  if (key === 'errors' || key === 'cpu' || key === 'memory') return `${trim(value)}`;
  return trim(value);
};

const pad2 = (value) => String(value).padStart(2, '0');
const clockTime = (ms) => {
  const date = new Date(ms);
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
};
const dateLabel = (ms) => new Date(ms).toLocaleDateString(undefined, { month: 'short', day: '2-digit', year: 'numeric' });

// Width of the chart's container, so text isn't stretched. A callback ref, so
// measuring starts when the chart first appears (it isn't rendered until the
// run has two seconds of data).
const useWidth = () => {
  const [node, setNode] = useState(null);
  const [width, setWidth] = useState(800);
  useEffect(() => {
    if (!node) return undefined;
    const measure = (value) => setWidth(Math.max(320, Math.floor(value)));
    measure(node.getBoundingClientRect().width || 800);
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(([entry]) => measure(entry.contentRect.width));
    observer.observe(node);
    return () => observer.disconnect();
  }, [node]);
  return [setNode, width];
};

const LoadTestCharts = ({ timeline, requestNames, startedAt }) => {
  const [requestName, setRequestName] = useState('all');
  const [metric, setMetric] = useState('mean');
  const [visible, setVisible] = useState(defaultVisibility);
  const [hoverIndex, setHoverIndex] = useState(null);
  const [showTable, setShowTable] = useState(false);
  const [containerRef, width] = useWidth();

  const metricLabel = RESPONSE_METRICS.find((option) => option.value === metric)?.label || 'Response';
  const labelFor = (series) => series.label || metricLabel;

  const data = useMemo(() => {
    const pick = (point) => (requestName === 'all' ? point : point.byRequest?.[requestName]);
    return {
      seconds: timeline.map((point) => point.second),
      rps: timeline.map((point) => pick(point)?.rps ?? 0),
      latency: timeline.map((point) => pick(point)?.latency?.[metric] ?? null),
      errors: timeline.map((point) => {
        const scoped = pick(point);
        return scoped && scoped.rps ? (scoped.errorRate || 0) * 100 : 0;
      }),
      users: timeline.map((point) => point.activeVirtualUsers ?? null),
      cpu: timeline.map((point) => point.machine?.cpuPercent ?? null),
      memory: timeline.map((point) => point.machine?.memoryPercent ?? null)
    };
  }, [timeline, requestName, metric]);

  const requestOptions = [{ value: 'all', label: 'All requests' }, ...requestNames.map((name) => ({ value: name, label: name }))];
  const reset = () => {
    setRequestName('all');
    setMetric('mean');
    setVisible(defaultVisibility());
  };

  const filters = (
    <div className="chart-filters flex items-center justify-end gap-3">
      <button type="button" className="reset-button" onClick={reset} data-testid="load-test-chart-reset">Reset</button>
      <SelectMenu variant="inline" searchable placement="bottom-end" value={requestName} options={requestOptions} onChange={setRequestName} testId="load-test-chart-request" ariaLabel="Request" />
      <SelectMenu variant="inline" searchable placement="bottom-end" value={metric} options={RESPONSE_METRICS} onChange={setMetric} testId="load-test-chart-metric" ariaLabel="Response time metric" />
    </div>
  );

  if (timeline.length < 2) {
    return (
      <div className="load-test-chart flex flex-col gap-2" data-testid="load-test-charts">
        <div className="text-xs text-muted p-4 text-center" data-testid="load-test-charts-too-short">
          {timeline.length ? 'The run was shorter than two seconds, so there is no trend to chart. See the numbers above.' : 'Waiting for the first second of results…'}
        </div>
      </div>
    );
  }

  const count = timeline.length;
  const plotWidth = width - PAD.left - PAD.right;
  const plotHeight = HEIGHT - PAD.top - PAD.bottom;
  const x = (index) => PAD.left + (count > 1 ? (index / (count - 1)) * plotWidth : plotWidth / 2);

  const maxOf = (values) => Math.max(0, ...values.filter((value) => value !== null && value !== undefined));
  const scales = {
    percent: 100,
    ms: niceMax(maxOf(data.latency)),
    rps: niceMax(maxOf(data.rps)),
    // Users have no axis; the line peaks at 90% of the height and the tooltip shows the count.
    users: Math.max(1, maxOf(data.users)) / 0.9
  };
  const y = (axis, value) => PAD.top + plotHeight - (Math.min(value, scales[axis]) / scales[axis]) * plotHeight;

  // Draw at most one point per two pixels; the tooltip still reads every second.
  const stride = Math.max(1, Math.ceil(count / Math.max(1, plotWidth / 2)));
  const pathFor = (series) => {
    const values = data[series.key];
    let path = '';
    let pen = false;
    for (let index = 0; index < count; index += 1) {
      if (index % stride !== 0 && index !== count - 1) continue;
      const value = values[index];
      if (value === null || value === undefined) {
        pen = false;
        continue;
      }
      path += `${pen ? 'L' : 'M'}${x(index).toFixed(1)},${y(series.axis, value).toFixed(1)}`;
      pen = true;
    }
    return path;
  };

  const timeAt = (index) => (startedAt ? startedAt + data.seconds[index] * 1000 : null);
  const xLabel = (index) => (startedAt ? clockTime(timeAt(index)) : `${data.seconds[index]}s`);
  const xTicks = Array.from({ length: 6 }, (_, tick) => Math.round((tick / 5) * (count - 1)));

  const handlePointer = (event) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    const relative = (event.clientX - bounds.left - PAD.left) / plotWidth;
    if (relative < -0.02 || relative > 1.02) {
      setHoverIndex(null);
      return;
    }
    setHoverIndex(Math.max(0, Math.min(count - 1, Math.round(relative * (count - 1)))));
  };

  const shown = SERIES.filter((series) => visible[series.key]);
  const tooltipLeft = hoverIndex !== null ? Math.min(x(hoverIndex) + 12, width - 260) : 0;

  return (
    <div className="load-test-chart flex flex-col gap-2" data-testid="load-test-charts">
      {filters}
      <div ref={containerRef} className="chart-area relative">
        <svg
          width={width}
          height={HEIGHT}
          role="img"
          aria-label={`Load test over ${count} seconds`}
          onMouseMove={handlePointer}
          onMouseLeave={() => setHoverIndex(null)}
          data-testid="load-test-chart"
        >
          {Array.from({ length: Y_TICKS + 1 }, (_, tick) => {
            const fraction = tick / Y_TICKS;
            const lineY = PAD.top + plotHeight - fraction * plotHeight;
            return (
              <g key={tick}>
                <text x={PAD.left - 8} y={lineY + 4} textAnchor="end" className="axis-percent">{tick === Y_TICKS ? `% ${Math.round(fraction * 100)}` : Math.round(fraction * 100)}</text>
                <text x={PAD.left + plotWidth + 10} y={lineY + 4} className="axis-ms">{trim(fraction * scales.ms)}</text>
                <text x={PAD.left + plotWidth + 54} y={lineY + 4} className="axis-rps">{trim(fraction * scales.rps)}</text>
              </g>
            );
          })}
          <line x1={PAD.left} x2={PAD.left} y1={PAD.top} y2={PAD.top + plotHeight} className="axis-line" />
          <line x1={PAD.left + plotWidth} x2={PAD.left + plotWidth} y1={PAD.top} y2={PAD.top + plotHeight} className="axis-line" />
          <line x1={PAD.left} x2={PAD.left + plotWidth} y1={PAD.top + plotHeight} y2={PAD.top + plotHeight} className="axis-line" />
          {xTicks.map((index, tick) => (
            <text key={tick} x={x(index)} y={HEIGHT - 8} textAnchor={tick === 0 ? 'start' : tick === xTicks.length - 1 ? 'end' : 'middle'} className="axis-time">{xLabel(index)}</text>
          ))}

          {shown.map((series) => (
            <path key={series.key} d={pathFor(series)} className={`series-line ${series.className} ${series.dotted ? 'dotted' : ''}`} fill="none" data-testid={`load-test-series-${series.key}`} />
          ))}

          {hoverIndex !== null && (
            <g>
              <line x1={x(hoverIndex)} x2={x(hoverIndex)} y1={PAD.top} y2={PAD.top + plotHeight} className="crosshair" />
              {shown.map((series) => {
                const value = data[series.key][hoverIndex];
                if (value === null || value === undefined) return null;
                return <circle key={series.key} cx={x(hoverIndex)} cy={y(series.axis, value)} r="4" className={`series-dot ${series.className}`} />;
              })}
            </g>
          )}
        </svg>

        {hoverIndex !== null && (
          <div className="chart-tooltip" style={{ left: tooltipLeft, top: PAD.top + 24 }} data-testid="load-test-chart-tooltip">
            <div className="tooltip-title">
              {startedAt
                ? `${dateLabel(timeAt(hoverIndex))} ${clockTime(timeAt(hoverIndex))} – ${clockTime(timeAt(hoverIndex) + 1000)}`
                : `Second ${data.seconds[hoverIndex] + 1}`}
            </div>
            {shown.map((series) => (
              <div key={series.key} className="tooltip-row">
                <span className={`legend-dot ${series.className}`} />
                <span className="flex-1">{labelFor(series)}</span>
                <span className="tooltip-value">{formatValue(series.key, data[series.key][hoverIndex])}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="chart-legend flex flex-wrap items-center justify-end gap-4">
        {SERIES.map((series) => (
          <button
            key={series.key}
            type="button"
            className={`legend-item ${visible[series.key] ? '' : 'is-off'}`}
            onClick={() => setVisible((current) => ({ ...current, [series.key]: !current[series.key] }))}
            aria-pressed={visible[series.key]}
            data-testid={`load-test-legend-${series.key}`}
          >
            <span className={`legend-swatch ${series.className} ${series.dotted ? 'dotted' : ''}`} />
            {labelFor(series)}
          </button>
        ))}
        <button type="button" className="link-button" onClick={() => setShowTable((value) => !value)} data-testid="load-test-chart-table-toggle">
          {showTable ? 'Hide table' : 'View as table'}
        </button>
      </div>

      {showTable && (
        <div className="max-h-64 overflow-auto">
          <table data-testid="load-test-chart-table">
            <thead>
              <tr>
                <th>Time</th>
                {SERIES.map((series) => <th key={series.key}>{labelFor(series)}</th>)}
              </tr>
            </thead>
            <tbody>
              {data.seconds.map((second, index) => (
                <tr key={second}>
                  <td>{xLabel(index)}</td>
                  {SERIES.map((series) => <td key={series.key}>{formatValue(series.key, data[series.key][index])}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

export default LoadTestCharts;
