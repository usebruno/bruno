import React from 'react';
import { useDispatch } from 'react-redux';
import toast from 'react-hot-toast';
import { IconAlertTriangle, IconDownload, IconInfoCircle } from '@tabler/icons';
import MenuDropdown from 'ui/MenuDropdown';
import { exportLoadTestReport } from 'providers/ReduxStore/slices/load-tests-actions';
import { EXPORT_FORMATS, exportFileBaseName } from '../exporters';
import { cpuWarningPercent, normalizeCpuLimit } from '../cpuLimit';

const formatNumber = (value, digits = 0) => (value === null || value === undefined || Number.isNaN(value)
  ? '–'
  : value.toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits }));
const formatMs = (value) => (value === null || value === undefined ? '–' : `${Math.round(value).toLocaleString()} ms`);
const formatPercent = (value) => (value === null || value === undefined ? '–' : formatNumber(value * 100, 2));

const THRESHOLD_LABELS = { p95: 'p95', p99: 'p99', errorRate: 'Error rate' };
const thresholdValue = (metric, value) => (metric === 'errorRate' ? `${formatNumber((value || 0) * 100, 2)}%` : formatMs(value));

const STATUS_LABELS = {
  starting: 'Starting',
  running: 'Running',
  stopping: 'Stopping',
  done: 'Finished',
  failed: 'Failed'
};

// The load generator's CPU (all workers, as a share of the whole machine) above
// this means the results include delay from this machine. Postman warns at a
// similar point. The first seconds are skipped: starting workers spikes CPU.
export const CPU_WARNING_PERCENT = 70;
const STARTUP_SECONDS = 3;

export const machineLimit = ({ timeline = [], machine }) => {
  const steady = timeline.filter((point) => point.second >= STARTUP_SECONDS && point.machine);
  const peakCpu = steady.length ? Math.max(...steady.map((point) => point.machine.cpuPercent || 0)) : machine?.peakCpuPercent ?? 0;
  const saturated = timeline.some((point) => point.saturated);
  const cpuLimit = normalizeCpuLimit(machine?.cpuLimit ?? 100);
  const threshold = cpuWarningPercent(cpuLimit);
  const overCpu = peakCpu >= threshold;
  return { peakCpu, cpuLimit, overCpu, saturated, limited: overCpu || saturated };
};

const Metric = ({ label, info, value, className = '', testId }) => (
  <div className="summary-metric" data-testid={testId}>
    <div className="summary-label">
      {label}
      <span className="summary-info" title={info} aria-label={info}><IconInfoCircle size={13} strokeWidth={1.5} /></span>
    </div>
    <div className={`summary-value ${className}`}>{value}</div>
  </div>
);

const formatElapsed = (report, progress) => {
  const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
  if (report) return report.durationSec < 10 ? `${report.durationSec.toFixed(1)} s` : clock(report.durationSec);
  if (!progress) return '–';
  return progress.durationSec ? `${clock(progress.elapsedSec)} / ${clock(progress.durationSec)}` : clock(progress.elapsedSec);
};

/**
 * The run at a glance: a status line (state, time, users, pass/fail, export)
 * above one row of headline numbers, like Postman's summary bar.
 */
const RunSummary = ({ status, phase, report, progress, collectionName, timeline = [], onStop }) => {
  const dispatch = useDispatch();
  const totals = report?.totals || progress?.totals;
  const machine = report?.machine || progress?.machine;
  const latency = totals?.latency || {};
  const errorRate = totals ? totals.errorRate || 0 : null;
  const failureRate = totals ? totals.failureRate || 0 : null;
  const users = report?.virtualUsers ? report.virtualUsers.peakActive : progress?.activeVirtualUsers;
  const iterations = report
    ? report.totals.iterationsPlanned ? `${report.totals.iterationsCompleted} / ${report.totals.iterationsPlanned}` : null
    : progress?.iterations?.planned ? `${progress.iterations.completed} / ${progress.iterations.planned}` : null;
  const limit = machineLimit({ timeline, machine });
  const clientMs = totals?.clientMsPerRequest;
  const requested = report?.requested || progress?.requested;
  // Requests-per-second runs: how close the run came to the target, and why not.
  const dropped = report?.totals?.droppedStarts || 0;
  const rateTarget = requested?.requestsPerSecond
    ? `Target ${formatNumber(requested.requestsPerSecond)} req/s · reached ${formatNumber(totals?.rps ?? 0)}${report?.senders ? ` · ${formatNumber(report.senders.created)} senders used` : ''}`
    : null;
  const isRunning = status === 'running';
  const statusLabel = status === 'running' && phase === 'setup' ? 'Running setup' : status === 'running' && phase === 'teardown' ? 'Running teardown' : STATUS_LABELS[status] || status;

  const exportItems = EXPORT_FORMATS.map((format) => ({
    id: format.value,
    label: format.label,
    onClick: () => {
      dispatch(exportLoadTestReport({
        extension: format.extension,
        fileName: `${exportFileBaseName(report, collectionName)}${format.suffix || ''}`,
        content: format.build(report, { collectionName })
      }))
        .then((result) => {
          if (result?.filePath) toast.success(`Saved ${format.label} report`);
        })
        .catch((error) => toast.error(error?.message || 'Could not export the report'));
    }
  }));

  return (
    <div className="run-summary flex flex-col gap-2" data-testid="load-test-stats">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
        <span className={`status-pill status-${status}`} data-testid="load-test-status">{statusLabel}</span>
        <span className="text-muted" data-testid="load-test-elapsed">{formatElapsed(report, progress)}</span>
        <span className="text-muted" data-testid="load-test-active-users">{users ?? '–'} {report ? 'users at peak' : 'users active'}</span>
        {iterations && <span className="text-muted" data-testid="load-test-iterations-progress">{iterations} runs</span>}
        {rateTarget && <span className="text-muted" data-testid="load-test-rate-target">{rateTarget}</span>}
        {machine?.workers && (
          <span className="text-muted" data-testid="load-test-workers" title={machine.workerChoice?.mode === 'auto' ? `Auto: ${machine.workerChoice.performanceCores ? `${machine.workerChoice.performanceCores} performance cores` : 'about half the cores'}${machine.workerChoice.busyAtStartPercent ? `; other apps were using ${machine.workerChoice.busyAtStartPercent}% CPU at the start` : ''}` : undefined}>
            {machine.workers} {machine.workers === 1 ? 'worker' : 'workers'}{machine.workerChoice?.mode === 'auto' ? ' (auto)' : machine.workerChoice?.mode === 'max' ? ' (maximum)' : ''}
          </span>
        )}
        {machine?.workerChoice?.busyAtStartPercent >= 25 && (
          <span className="warning" data-testid="load-test-busy-at-start">other apps were using {machine.workerChoice.busyAtStartPercent}% CPU at the start</span>
        )}
        {report?.burst && <span className="text-muted" data-testid="load-test-start-spread">users started within {Math.round(report.burst.startSpreadMs)} ms</span>}
        {report?.thresholds?.map((threshold) => (
          <span key={`${threshold.metric}${threshold.op}${threshold.value}`} className={threshold.passed ? 'text-pass' : 'text-fail'} data-testid={`load-test-threshold-${threshold.metric}`}>
            {threshold.passed ? '✓' : '✗'} {THRESHOLD_LABELS[threshold.metric] || threshold.metric} {threshold.op} {thresholdValue(threshold.metric, threshold.value)}
          </span>
        ))}
        {report && (
          <span className="ml-auto">
            <MenuDropdown items={exportItems} placement="bottom-end" data-testid="load-test-export">
              <button type="button" className="select-menu-inline" data-testid="load-test-export-trigger">
                <IconDownload size={14} strokeWidth={1.5} /> Export
              </button>
            </MenuDropdown>
          </span>
        )}
      </div>

      {limit.limited && (
        <div className="machine-banner" role="alert" data-testid="load-test-machine-banner">
          <IconAlertTriangle size={16} strokeWidth={1.5} />
          <span className="flex-1">
            {limit.overCpu
              ? `CPU peaked at ${formatNumber(limit.peakCpu, 1)}%.`
              : 'A load-test worker was busy more than 90% of the time.'}
          </span>
          {isRunning && onStop && (
            <button type="button" className="banner-button" onClick={onStop} data-testid="load-test-banner-stop">Stop run</button>
          )}
        </div>
      )}

      {dropped > 0 && requested?.requestsPerSecond && (
        <div className="machine-banner" role="alert" data-testid="load-test-dropped-banner">
          <IconAlertTriangle size={16} strokeWidth={1.5} />
          <span className="flex-1">
            {formatNumber(dropped)} {dropped === 1 ? 'run' : 'runs'} couldn't start because every sender was still waiting for the server: it got too slow to keep up with {formatNumber(requested.requestsPerSecond)} req/s{report?.senders && report.senders.created >= report.senders.max ? `, even with all ${formatNumber(report.senders.max)} senders` : ''}.
          </span>
        </div>
      )}

      <div className="summary-bar">
        <Metric label="Total requests sent" info="Requests sent during the test, excluding setup and teardown." value={formatNumber(totals?.count ?? 0)} testId="load-test-requests" />
        <Metric label="Requests/second" info="Average requests completed per second." value={formatNumber(totals?.rps, 2)} testId="load-test-rps" />
        <Metric label="Avg. response time" info="Mean time from sending a request to receiving the full response." value={formatMs(latency.mean)} testId="load-test-avg" />
        <Metric label="Time on this machine" info="Average time per request spent on this machine outside the network round trip: preparing the request, running its scripts and tests, and waiting for the CPU. High values mean this machine, not the server, is slowing users down." value={formatMs(clientMs)} className={limit.limited ? 'warning' : ''} testId="load-test-client-time" />
        <Metric label="P90" info="90% of requests were faster than this." value={formatMs(latency.p90)} testId="load-test-p90" />
        <Metric label="P95" info="95% of requests were faster than this." value={formatMs(latency.p95)} testId="load-test-p95" />
        <Metric label="P99" info="99% of requests were faster than this." value={formatMs(latency.p99)} testId="load-test-p99" />
        <Metric label="Error %" info="Requests that failed: HTTP 4xx/5xx, timeouts, connection or TLS failures, or script errors." value={formatPercent(errorRate)} className={errorRate ? 'text-fail' : 'text-pass'} testId="load-test-error-rate" />
        <Metric label="Failure %" info="Requests with at least one failed assertion or test." value={formatPercent(failureRate)} className={failureRate ? 'text-fail' : 'text-pass'} testId="load-test-failure-rate" />
        <Metric label="Peak CPU %" info="Highest CPU use of this machine's load generator. Near 100% means the results include delay from this machine." value={machine ? `${formatNumber(Math.max(limit.peakCpu, 0), 1)} %` : '–'} className={limit.overCpu ? 'warning' : ''} testId="load-test-cpu" />
        <Metric label="Peak Memory %" info="Highest memory use of the load generator, as a share of this machine's memory." value={machine?.peakMemoryPercent !== undefined ? `${formatNumber(machine.peakMemoryPercent, 1)} %` : '–'} testId="load-test-memory" />
      </div>
    </div>
  );
};

export default RunSummary;
