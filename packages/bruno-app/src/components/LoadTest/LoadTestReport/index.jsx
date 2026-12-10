import React from 'react';
import { useDispatch } from 'react-redux';
import toast from 'react-hot-toast';
import { exportLoadTestReport } from 'providers/ReduxStore/slices/load-tests-actions';
import { EXPORT_FORMATS, exportFileBaseName, statusCategory } from '../exporters';

const formatMs = (value) => (value === null || value === undefined ? '–' : `${Math.round(value)} ms`);
const formatRate = (value) => (value === null || value === undefined ? '–' : value.toFixed(1));
const formatPercent = (value) => `${((value || 0) * 100).toFixed(2)}%`;

const THRESHOLD_LABELS = {
  p95: 'p95 latency',
  p99: 'p99 latency',
  errorRate: 'Error rate'
};

const formatThresholdValue = (metric, value) => (metric === 'errorRate' ? formatPercent(value) : formatMs(value));

// Did every virtual user actually run? Compares observed throughput with what
// the configured users should produce, and shows how evenly they worked.
const VirtualUserCheck = ({ virtualUsers, throughputCheck, burst }) => {
  if (!virtualUsers) return null;
  const { configured, peakActive, started, iterationsPerUser } = virtualUsers;
  const allReached = peakActive >= configured;
  const throughputOk = !throughputCheck || throughputCheck.ratio >= 0.9;

  return (
    <div className="stat px-3 py-2 text-sm flex flex-col gap-1" data-testid="load-test-vu-check">
      <div className={allReached ? 'text-pass' : 'text-fail'} data-testid="load-test-vu-peak">
        {allReached ? '✓' : '✗'} {peakActive} of {configured} virtual users active at peak ({started} started)
      </div>
      {iterationsPerUser && (
        <div className="text-muted" data-testid="load-test-vu-iterations">
          Iterations per user: min {iterationsPerUser.min} · avg {iterationsPerUser.avg.toFixed(1)} · max {iterationsPerUser.max}
        </div>
      )}
      {burst && (
        <div data-testid="load-test-burst">
          All {burst.users} users started their first request within <strong>{Math.round(burst.startSpreadMs)} ms</strong> of each other
          <span className="text-muted"> (first at +{Math.round(burst.firstStartMs)} ms, last at +{Math.round(burst.lastStartMs)} ms after the shared start time)</span>
        </div>
      )}
      {throughputCheck && (
        <div className={throughputOk ? 'text-pass' : 'text-fail'} data-testid="load-test-throughput-check">
          {throughputOk ? '✓' : '✗'} Throughput {formatRate(throughputCheck.observedRps)} req/s vs expected {formatRate(throughputCheck.expectedRps)} req/s
          <span className="text-muted">
            {' '}({throughputCheck.users} users × {throughputCheck.requestsPerIteration} request{throughputCheck.requestsPerIteration === 1 ? '' : 's'} ÷ ({formatMs(throughputCheck.meanIterationMs)} iteration + {formatMs(throughputCheck.thinkTimeMs)} think time))
          </span>
        </div>
      )}
      <div className="text-muted text-xs">
        Tip: add a header such as <code>X-VU: {'{{__vu}}'}</code> and count distinct values in your server logs. <code>{'{{__iteration}}'}</code> is also available.
      </div>
    </div>
  );
};

const STATUS_CLASSES = {
  success: 'text-pass',
  warning: 'warning',
  error: 'text-fail',
  neutral: 'text-muted'
};

const StatusCodes = ({ statuses }) => (
  <span className="flex flex-wrap justify-end gap-1">
    {Object.entries(statuses).map(([status, count]) => (
      <span key={status} className={`status-chip ${STATUS_CLASSES[statusCategory(status)]}`} data-testid={`load-test-status-${status}`}>
        {status} × {count}
      </span>
    ))}
  </span>
);

const LoadTestReport = ({ report, collectionName }) => {
  const dispatch = useDispatch();
  const { totals, byRequest, thresholds, warnings, workers } = report;
  const requestsWithErrors = byRequest.filter((row) => row.errors?.length);

  const handleExport = (format) => {
    const meta = { collectionName };
    dispatch(exportLoadTestReport({
      extension: format.extension,
      fileName: `${exportFileBaseName(report, collectionName)}${format.suffix || ''}`,
      content: format.build(report, meta)
    }))
      .then((result) => {
        if (result?.filePath) toast.success(`Saved ${format.label} report`);
      })
      .catch((error) => toast.error(error?.message || 'Could not export the report'));
  };

  return (
    <div className="flex flex-col gap-4" data-testid="load-test-report">
      <div className="flex items-center justify-between">
        <div className="font-medium">Report</div>
        <div className="flex flex-wrap items-center gap-3 text-xs" data-testid="load-test-export">
          <span className="text-muted">Export:</span>
          {EXPORT_FORMATS.map((format) => (
            <button key={format.value} type="button" className="link-button" onClick={() => handleExport(format)} data-testid={`load-test-export-${format.value}`}>
              {format.label}
            </button>
          ))}
        </div>
      </div>
      {thresholds.length > 0 && (
        <div className="flex flex-wrap gap-3">
          {thresholds.map((threshold) => (
            <span
              key={`${threshold.metric}${threshold.op}${threshold.value}`}
              className={threshold.passed ? 'text-pass' : 'text-fail'}
              data-testid={`load-test-threshold-${threshold.metric}`}
            >
              {threshold.passed ? '✓' : '✗'} {THRESHOLD_LABELS[threshold.metric] || threshold.metric} {threshold.op} {formatThresholdValue(threshold.metric, threshold.value)}
              {' '}(actual {formatThresholdValue(threshold.metric, threshold.actual)})
            </span>
          ))}
        </div>
      )}

      <VirtualUserCheck virtualUsers={report.virtualUsers} throughputCheck={report.throughputCheck} burst={report.burst} />

      <div className="text-xs text-muted">
        {totals.count} requests in {report.durationSec.toFixed(1)} s · {totals.iterationsCompleted} iterations
        {totals.droppedStarts > 0 && ` · ${totals.droppedStarts} starts dropped (not enough virtual users)`}
        {` · ${workers.count} worker${workers.count === 1 ? '' : 's'}`}
        {report.stoppedEarly && ' · stopped early'}
      </div>

      <table>
        <thead>
          <tr>
            <th>Request</th>
            <th>Count</th>
            <th>Req/s</th>
            <th>p50</th>
            <th>p95</th>
            <th>p99</th>
            <th>Max</th>
            <th>HTTP errors</th>
            <th>Transport errors</th>
            <th>Script errors</th>
            <th>Checks failed</th>
            <th>Status codes</th>
          </tr>
        </thead>
        <tbody>
          {byRequest.map((row) => (
            <tr key={row.name}>
              <td>{row.name}</td>
              <td>{row.count}</td>
              <td>{formatRate(row.rps)}</td>
              <td>{formatMs(row.latency.p50)}</td>
              <td>{formatMs(row.latency.p95)}</td>
              <td>{formatMs(row.latency.p99)}</td>
              <td>{formatMs(row.latency.max)}</td>
              <td className={row.httpErrors ? 'text-fail' : ''}>{row.httpErrors}</td>
              <td className={row.transportErrors ? 'text-fail' : ''}>{row.transportErrors}</td>
              <td className={row.scriptErrors ? 'text-fail' : ''}>{row.scriptErrors}</td>
              <td className={row.checksFailed ? 'text-fail' : ''}>{row.checksFailed}</td>
              <td>
                <StatusCodes statuses={row.statuses} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {requestsWithErrors.length > 0 && (
        <div className="error-list flex flex-col gap-2" data-testid="load-test-errors">
          <div className="font-medium">Errors</div>
          {requestsWithErrors.map((row) => (
            <div key={row.name}>
              <div className="text-muted">{row.name}</div>
              <ul className="list-disc pl-4">
                {row.errors.map((error) => (
                  <li key={error.message} className="text-fail">{error.message} <span className="text-muted">×{error.count}</span></li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}

      {warnings.length > 0 && (
        <ul className="warning text-xs list-disc pl-4" data-testid="load-test-warnings">
          {warnings.map((warning) => <li key={warning}>{warning}</li>)}
        </ul>
      )}
    </div>
  );
};

export default LoadTestReport;
