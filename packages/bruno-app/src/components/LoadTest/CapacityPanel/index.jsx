import React from 'react';
import { IconGauge } from '@tabler/icons';
import Button from 'ui/Button/index';

const LIMIT_DESCRIPTIONS = {
  cpu: (result) => `CPU: about ${Math.round(result.cpuMsPerIteration)} ms of processing per iteration`,
  memory: (result) => `memory: about ${result.memoryPerUserMb.toFixed(1)} MB per user`,
  connections: (result) => `open connections: the system allows ${result.openFileLimit} open files`
};

const formatLimit = (value) => (Number.isFinite(value) ? value.toLocaleString() : 'no limit');

/**
 * Estimates how many virtual users this machine can run for the current
 * collection and settings, and recommends 75% of that.
 */
const CapacityPanel = ({ estimate, capacity, isStale, onEstimate, disabled, approximateRequests, sandboxMode }) => {
  const isRunning = estimate?.status === 'running';
  const result = estimate?.result;

  return (
    <div className="stat px-3 py-2 flex flex-col gap-2 text-sm" data-testid="load-test-capacity">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="font-medium">How many users can this machine run?</div>
          <div className="text-xs text-muted">
            Runs your requests for about 5 seconds with {approximateRequests.toLocaleString()} users against your server and measures the cost per user.
          </div>
        </div>
        <Button
          variant="outline"
          size="sm"
          icon={<IconGauge size={14} />}
          onClick={onEstimate}
          disabled={disabled || isRunning}
          loading={isRunning}
          data-testid="load-test-estimate"
        >
          {isRunning ? 'Estimating…' : result ? 'Estimate again' : 'Estimate capacity'}
        </Button>
      </div>

      {estimate?.status === 'failed' && (
        <div className="text-fail text-xs" data-testid="load-test-estimate-error">{estimate.error}</div>
      )}

      {capacity && result && (
        <div className="flex flex-col gap-1" data-testid="load-test-estimate-result">
          {isStale && (
            <div className="warning text-xs" data-testid="load-test-estimate-stale">
              Settings changed since this estimate (mode, requests or sandbox). Estimate again for an accurate number.
            </div>
          )}
          <div>
            <span className="text-pass font-medium" data-testid="load-test-recommended">Recommended: up to {capacity.recommendedMax.toLocaleString()} users</span>
            {Number.isFinite(capacity.recommendedRps) && (
              <span className="text-muted" data-testid="load-test-recommended-rps"> ≈ {Math.round(capacity.recommendedRps).toLocaleString()} requests/s</span>
            )}
            <span className="text-muted">
              {' '}(estimated limit {capacity.estimatedMax.toLocaleString()}, set by {LIMIT_DESCRIPTIONS[capacity.limitingFactor](result)})
            </span>
          </div>
          <div className="text-xs text-muted" data-testid="load-test-estimate-limits">
            Limits with the current think time: CPU {formatLimit(capacity.limits.cpu)} · memory {formatLimit(capacity.limits.memory)} · connections {formatLimit(capacity.limits.connections)}
            {` · measured on ${result.workers} worker${result.workers === 1 ? '' : 's'} (${result.cores} cores), ${result.requestsSent} requests sent`}
            {result.failures > 0 && ` · ${result.failures} failed`}
            {Number.isFinite(capacity.maxRequestsPerSecond) && ` · this machine can send about ${Math.round(capacity.maxRequestsPerSecond).toLocaleString()} requests/s for these requests`}
          </div>
          {capacity.limitingFactor === 'cpu' && sandboxMode !== 'developer' && result.cpuMsPerIteration > 20 && (
            <div className="text-xs text-muted">
              Most of that time is Safe Mode script execution. Developer Mode runs scripts much faster, if your scripts are trusted.
            </div>
          )}
          {result.failures > 0 && result.lastError && (
            <div className="warning text-xs">Some calibration requests failed ({result.lastError}); the estimate may be off.</div>
          )}
        </div>
      )}
    </div>
  );
};

export default CapacityPanel;
