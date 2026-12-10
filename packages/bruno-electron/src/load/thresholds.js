/**
 * Pass/fail thresholds evaluated on the run totals.
 * A threshold is `{ metric, op, value }`, e.g. `{ metric: 'p95', op: '<', value: 500 }`.
 */
const METRICS = {
  p50: (totals) => totals.latency.p50,
  p90: (totals) => totals.latency.p90,
  p95: (totals) => totals.latency.p95,
  p99: (totals) => totals.latency.p99,
  errorRate: (totals) => totals.errorRate,
  checksFailed: (totals) => totals.checksFailed,
  rps: (totals) => totals.rps
};

const OPERATORS = {
  '<': (a, b) => a < b,
  '<=': (a, b) => a <= b,
  '>': (a, b) => a > b,
  '>=': (a, b) => a >= b
};

const evaluateThresholds = (thresholds, totals) => thresholds.map((threshold) => {
  const read = METRICS[threshold.metric];
  const compare = OPERATORS[threshold.op];
  if (!read || !compare) {
    return { ...threshold, actual: null, passed: false, error: 'Unknown metric or operator' };
  }
  const actual = read(totals);
  return { ...threshold, actual, passed: actual !== null && compare(actual, threshold.value) };
});

module.exports = { evaluateThresholds };
