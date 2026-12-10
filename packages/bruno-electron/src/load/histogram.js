/**
 * A small mergeable latency histogram.
 *
 * Values are recorded in milliseconds into log-linear buckets (each power of two
 * is split into 64 linear sub-buckets, about 1.5% relative precision). Two
 * histograms merge by adding bucket counts, so percentiles across workers are
 * computed from the merged distribution, never by averaging per-worker values.
 */
const SUB_BUCKETS = 64;
const MIN_VALUE = 0.01; // 10 µs; smaller values land in bucket 0

const bucketIndex = (value) => {
  if (!(value > MIN_VALUE)) return 0;
  const scaled = value / MIN_VALUE;
  const exponent = Math.floor(Math.log2(scaled));
  const base = 2 ** exponent;
  const sub = Math.floor(((scaled - base) / base) * SUB_BUCKETS);
  return 1 + exponent * SUB_BUCKETS + Math.min(sub, SUB_BUCKETS - 1);
};

// Upper edge of a bucket, used as the reported value for a percentile.
const bucketUpperValue = (index) => {
  if (index === 0) return MIN_VALUE;
  const offset = index - 1;
  const exponent = Math.floor(offset / SUB_BUCKETS);
  const sub = offset % SUB_BUCKETS;
  const base = 2 ** exponent;
  return (base + ((sub + 1) / SUB_BUCKETS) * base) * MIN_VALUE;
};

const createHistogram = () => ({ counts: {}, count: 0, sum: 0, min: Infinity, max: 0 });

const record = (histogram, value) => {
  const index = bucketIndex(value);
  histogram.counts[index] = (histogram.counts[index] || 0) + 1;
  histogram.count += 1;
  histogram.sum += value;
  if (value < histogram.min) histogram.min = value;
  if (value > histogram.max) histogram.max = value;
};

const merge = (target, source) => {
  if (!source || !source.count) return target;
  for (const [index, count] of Object.entries(source.counts)) {
    target.counts[index] = (target.counts[index] || 0) + count;
  }
  target.count += source.count;
  target.sum += source.sum;
  if (source.min < target.min) target.min = source.min;
  if (source.max > target.max) target.max = source.max;
  return target;
};

const percentile = (histogram, p) => {
  if (!histogram.count) return null;
  const rank = Math.max(1, Math.ceil((p / 100) * histogram.count));
  const indexes = Object.keys(histogram.counts).map(Number).sort((a, b) => a - b);
  let seen = 0;
  for (const index of indexes) {
    seen += histogram.counts[index];
    if (seen >= rank) {
      return Math.min(bucketUpperValue(index), histogram.max);
    }
  }
  return histogram.max;
};

const summarize = (histogram) => ({
  count: histogram.count,
  min: histogram.count ? histogram.min : null,
  max: histogram.count ? histogram.max : null,
  mean: histogram.count ? histogram.sum / histogram.count : null,
  p50: percentile(histogram, 50),
  p90: percentile(histogram, 90),
  p95: percentile(histogram, 95),
  p99: percentile(histogram, 99)
});

module.exports = {
  createHistogram,
  record,
  merge,
  percentile,
  summarize
};
