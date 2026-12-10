/**
 * Turns a worker failure into a message a user can act on.
 */
const v8 = require('node:v8');

const megabytes = (bytes) => `${(bytes / (1024 * 1024)).toFixed(1)} MB`;

// `spec` is optional; when given, its size is included to help diagnose the failure.
const describeWorkerError = (error, spec) => {
  if (error?.code === 'ERR_WORKER_OUT_OF_MEMORY') {
    const details = [`memory limit per worker ${megabytes(v8.getHeapStatistics().heap_size_limit)}`];
    if (spec) {
      details.push(`run data ${megabytes(Buffer.byteLength(JSON.stringify(spec)))}`, `${spec.items?.length ?? 0} requests`);
    }
    return `A load-test worker ran out of memory (${details.join(', ')}). Try fewer virtual users, or select fewer requests (a folder instead of the whole collection).`;
  }
  return error?.message || 'A load-test worker stopped unexpectedly.';
};

module.exports = { describeWorkerError };
