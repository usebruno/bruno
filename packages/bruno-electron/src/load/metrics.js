/**
 * Per-interval metrics a worker records and the coordinator merges.
 *
 * Outcome categories are kept separate so a report can say *why* a request
 * failed: an HTTP error status, a transport error (no response), a script
 * error, failed checks (assertions/tests), or interruption by the run stopping.
 */
const { createHistogram, record, merge, summarize } = require('./histogram');

const createRequestStats = () => ({
  latency: createHistogram(),
  count: 0,
  httpErrors: 0,
  transportErrors: 0,
  scriptErrors: 0,
  checksPassed: 0,
  checksFailed: 0,
  // Requests with at least one failed assertion or test.
  failedCheckRequests: 0,
  interrupted: 0,
  statuses: {},
  errorSamples: {}
});

const createInterval = () => ({
  requests: {},
  iterationsStarted: 0,
  iterationsCompleted: 0,
  droppedStarts: 0,
  schedulingLateness: createHistogram(),
  iterationDuration: createHistogram(),
  activeVirtualUsers: 0,
  // Highest concurrency seen during the interval; short runs can start and
  // finish between two once-per-second samples.
  peakActiveVirtualUsers: 0,
  firstIterationStartMs: null,
  lastIterationStartMs: null,
  loopDelayP99Ms: 0,
  loopUtilization: 0,
  // Time each request spent on this machine outside the network round trip:
  // preparing it, running its scripts and tests, and waiting for the CPU.
  clientMs: 0,
  clientRequests: 0
});

const MAX_ERROR_SAMPLES = 10;

// Counts distinct failure messages, so the report can say what went wrong.
const recordErrorSample = (stats, kind, message) => {
  const key = `${kind}: ${message || 'unknown error'}`.slice(0, 200);
  if (stats.errorSamples[key] !== undefined || Object.keys(stats.errorSamples).length < MAX_ERROR_SAMPLES) {
    stats.errorSamples[key] = (stats.errorSamples[key] || 0) + 1;
  }
};

const recordRequest = (interval, name, result) => {
  const stats = interval.requests[name] || (interval.requests[name] = createRequestStats());

  if (result.cancelled) {
    stats.interrupted += 1;
    return;
  }

  stats.count += 1;
  if (typeof result.durationMs === 'number') record(stats.latency, result.durationMs);
  if (result.status) stats.statuses[result.status] = (stats.statuses[result.status] || 0) + 1;
  if (result.errorKind === 'transport') {
    stats.transportErrors += 1;
    recordErrorSample(stats, 'Transport', result.code ? `${result.code} ${result.error}` : result.error);
  } else if (result.errorKind === 'script' || result.scriptErrors?.length) {
    stats.scriptErrors += 1;
    recordErrorSample(stats, 'Script', result.error || result.scriptErrors?.[0]?.message);
  }
  if (result.status >= 400) {
    stats.httpErrors += 1;
    recordErrorSample(stats, 'HTTP', `${result.status} ${result.statusText || ''}`.trim());
  }
  if (result.checks) {
    stats.checksPassed += result.checks.passed;
    stats.checksFailed += result.checks.failed;
    if (result.checks.failed > 0) stats.failedCheckRequests += 1;
  }
};

const mergeRequestStats = (target, source) => {
  merge(target.latency, source.latency);
  target.count += source.count;
  target.httpErrors += source.httpErrors;
  target.transportErrors += source.transportErrors;
  target.scriptErrors += source.scriptErrors;
  target.checksPassed += source.checksPassed;
  target.checksFailed += source.checksFailed;
  target.failedCheckRequests += source.failedCheckRequests || 0;
  target.interrupted += source.interrupted;
  for (const [status, count] of Object.entries(source.statuses)) {
    target.statuses[status] = (target.statuses[status] || 0) + count;
  }
  for (const [key, count] of Object.entries(source.errorSamples || {})) {
    if (target.errorSamples[key] !== undefined || Object.keys(target.errorSamples).length < MAX_ERROR_SAMPLES) {
      target.errorSamples[key] = (target.errorSamples[key] || 0) + count;
    }
  }
  return target;
};

const mergeInterval = (target, source) => {
  for (const [name, stats] of Object.entries(source.requests)) {
    target.requests[name] = mergeRequestStats(target.requests[name] || createRequestStats(), stats);
  }
  target.iterationsStarted += source.iterationsStarted;
  target.iterationsCompleted += source.iterationsCompleted;
  target.droppedStarts += source.droppedStarts;
  merge(target.schedulingLateness, source.schedulingLateness);
  merge(target.iterationDuration, source.iterationDuration);
  target.clientMs += source.clientMs || 0;
  target.clientRequests += source.clientRequests || 0;
  if (source.firstIterationStartMs !== null && source.firstIterationStartMs !== undefined) {
    target.firstIterationStartMs = target.firstIterationStartMs === null ? source.firstIterationStartMs : Math.min(target.firstIterationStartMs, source.firstIterationStartMs);
    target.lastIterationStartMs = target.lastIterationStartMs === null ? source.lastIterationStartMs : Math.max(target.lastIterationStartMs, source.lastIterationStartMs);
  }
  return target;
};

const failedRequests = (stats) => stats.httpErrors + stats.transportErrors + stats.scriptErrors;

const summarizeRequestStats = (stats, durationSec) => ({
  count: stats.count,
  rps: durationSec > 0 ? stats.count / durationSec : null,
  latency: summarize(stats.latency),
  failed: failedRequests(stats),
  errorRate: stats.count ? failedRequests(stats) / stats.count : 0,
  httpErrors: stats.httpErrors,
  transportErrors: stats.transportErrors,
  scriptErrors: stats.scriptErrors,
  checksPassed: stats.checksPassed,
  checksFailed: stats.checksFailed,
  failedCheckRequests: stats.failedCheckRequests,
  failureRate: stats.count ? stats.failedCheckRequests / stats.count : 0,
  interrupted: stats.interrupted,
  statuses: stats.statuses,
  errors: Object.entries(stats.errorSamples)
    .map(([message, count]) => ({ message, count }))
    .sort((a, b) => b.count - a.count)
});

// Metrics are keyed by request label. Requests that share a name get "(2)", "(3)"…
// so two "New Request"s stay separate rows. Order and method come along for display.
const requestLabels = (items = []) => {
  const seen = {};
  return items.map((item) => {
    seen[item.name] = (seen[item.name] || 0) + 1;
    return {
      uid: item.uid,
      label: seen[item.name] > 1 ? `${item.name} (${seen[item.name]})` : item.name,
      name: item.name,
      method: item.type === 'graphql-request' ? 'GQL' : String(item.request?.method || '').toUpperCase(),
      type: item.type
    };
  });
};

const combineRequests = (interval) => {
  const overall = createRequestStats();
  for (const stats of Object.values(interval.requests)) mergeRequestStats(overall, stats);
  return overall;
};

module.exports = {
  createInterval,
  createRequestStats,
  recordRequest,
  mergeInterval,
  mergeRequestStats,
  summarizeRequestStats,
  combineRequests,
  requestLabels
};
