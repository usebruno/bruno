/**
 * Estimates how many virtual users this machine can run for a collection.
 *
 * It measures, with every worker running at once:
 *   - memory per virtual user (and the fixed cost of each worker)
 *   - CPU time per iteration (scripts, request preparation, body parsing)
 *   - how long one iteration takes against the real server
 * and reads the open-file limit. The renderer turns these into a user limit
 * for the current think time; nothing here depends on think time.
 */
const { workersForCpuLimit } = require('./cpu-limit');
const os = require('node:os');
const path = require('node:path');
const { execSync } = require('node:child_process');
const { Worker } = require('node:worker_threads');
const { describeWorkerError } = require('./worker-errors');
const { runItemsInOrder } = require('./setup-teardown');
const { rawGroupsOf, normalizeGroups, requestsPerRun } = require('./groups');
const { createEngine } = require('../engine');
const { createExecutionContext } = require('../engine/context');
const { createSnapshotSettingsProvider, createSnapshotOAuth2Provider } = require('../engine/snapshot-adapters');

const USERS_PER_WORKER = 8;
// Users loop concurrently for WARM_UP_MS before measuring, so first-run costs (code
// warm-up, shared sandboxes, connection setup) don't inflate the CPU figure; then
// for MEASURE_MS. A few runs was not enough: it overstated the cost about 2x.
const WARM_UP_MS = 2000;
const MEASURE_MS = 3000;
// The limit is a worker's whole core; the recommendation (75% of it) is the headroom.
const CPU_TARGET = 1;
// Share of total memory a run may use for virtual users.
const MEMORY_BUDGET_SHARE = 0.4;
// Allowance for work outside the worker threads (garbage collection, the coordinator).
const OVERHEAD_FACTOR = 1.1;
// Open files kept free for the app itself.
const FILE_RESERVE = 256;

const cpuCount = () => (typeof os.availableParallelism === 'function' ? os.availableParallelism() : os.cpus().length);

const readOpenFileLimit = () => {
  if (process.platform === 'win32') return null;
  try {
    const value = execSync('ulimit -n', { shell: '/bin/sh', encoding: 'utf8' }).trim();
    return value === 'unlimited' ? null : Number(value) || null;
  } catch (error) {
    return null;
  }
};

const median = (values) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

const measureCapacity = async ({ spec, workerCount, workerScript }) => {
  const cores = cpuCount();
  const count = workerCount || workersForCpuLimit({ cpuLimit: spec.cpuLimit, cores, maxWorkers: spec.maxWorkers });
  const memoryBefore = process.memoryUsage().rss;

  const workers = Array.from({ length: count }, (_, workerIndex) => new Worker(workerScript, {
    workerData: { spec, workerIndex, workerCount: count, usersPerWorker: USERS_PER_WORKER }
  }));

  // Sends a message to every worker and waits for each one's reply of the given type.
  const broadcast = (message, replyType) => Promise.all(workers.map((worker) => new Promise((resolve, reject) => {
    const onMessage = (reply) => {
      if (reply.type === replyType) {
        worker.off('message', onMessage);
        resolve(reply);
      } else if (reply.type === 'failed') {
        worker.off('message', onMessage);
        reject(new Error(reply.message));
      }
    };
    worker.on('message', onMessage);
    worker.once('error', (error) => reject(new Error(describeWorkerError(error, spec))));
    if (message) worker.postMessage(message);
  })));

  try {
    await broadcast(null, 'ready');
    const memoryWithWorkers = process.memoryUsage().rss;

    const ready = await broadcast({ type: 'create-users' }, 'users-ready');
    const memoryWithUsers = process.memoryUsage().rss;
    const iterationMs = median(ready.flatMap((reply) => reply.warmUpDurations));

    await broadcast({ type: 'measure', durationMs: WARM_UP_MS }, 'measured');

    const startedAt = performance.now();
    const measured = await broadcast({ type: 'measure', durationMs: MEASURE_MS }, 'measured');
    const wallMs = performance.now() - startedAt;

    const iterations = measured.reduce((sum, reply) => sum + reply.iterations, 0);
    const requestsSent = measured.reduce((sum, reply) => sum + reply.requestsSent, 0);
    const failures = measured.reduce((sum, reply) => sum + reply.failures, 0);
    const lastError = measured.map((reply) => reply.lastError).find(Boolean) || null;

    const busyMs = measured.reduce((sum, reply) => sum + reply.busyMs, 0);
    const cpuMsPerIteration = Math.max(0.05, (busyMs / Math.max(1, iterations)) * OVERHEAD_FACTOR);
    const totalUsers = count * USERS_PER_WORKER;
    const workerOverheadMb = Math.max(0, (memoryWithWorkers - memoryBefore) / count / (1024 * 1024));
    const memoryPerUserMb = Math.max(0.5, (memoryWithUsers - memoryWithWorkers) / totalUsers / (1024 * 1024));
    const memoryBudgetMb = (os.totalmem() * MEMORY_BUDGET_SHARE) / (1024 * 1024) - workerOverheadMb * count;
    const openFileLimit = readOpenFileLimit();

    return {
      measuredAt: Date.now(),
      cores,
      workers: count,
      iterationMs,
      cpuMsPerIteration,
      // Iterations per second all workers can sustain at the CPU target.
      capacityIterationsPerSecond: (count * 1000 * CPU_TARGET) / cpuMsPerIteration,
      measuredIterationsPerSecond: iterations / (wallMs / 1000),
      memoryPerUserMb,
      workerOverheadMb,
      memoryLimitUsers: Math.max(0, Math.floor(memoryBudgetMb / memoryPerUserMb)),
      // HTTP/1.1 needs at most one connection per user that has a request in flight.
      connectionLimitUsers: openFileLimit ? Math.max(0, openFileLimit - FILE_RESERVE) : null,
      openFileLimit,
      totalMemoryMb: os.totalmem() / (1024 * 1024),
      requestsPerIteration: Math.max(1, requestsPerRun(normalizeGroups(spec))),
      requestsSent,
      failures,
      lastError
    };
  } finally {
    await Promise.all(workers.map((worker) => worker.terminate()));
  }
};

// Once-per-test setup runs before measuring (its variables reach every
// calibration user) and teardown runs afterwards, as in a real run.
const estimateCapacity = async ({ spec, workerCount, workerScript = path.join(__dirname, 'calibration-worker.js') }) => {
  // Once-per-test setup runs before measuring (per group; its variables reach
  // that group's calibration users) and teardown runs afterwards, as in a real run.
  const groups = normalizeGroups(spec);
  const perTest = groups.filter((group) => group.setupScope === 'test' && (group.setupItems.length || group.teardownItems.length));
  if (!perTest.length) return measureCapacity({ spec, workerCount, workerScript });

  const engine = createEngine({
    settings: createSnapshotSettingsProvider(spec.settings),
    events: { emit: () => {} },
    oauth2: createSnapshotOAuth2Provider(spec.oauth2Tokens)
  });
  const rawGroups = rawGroupsOf(spec).map((group) => ({ ...group }));
  const contexts = new Map();
  try {
    for (const group of perTest) {
      const context = createExecutionContext({
        collection: spec.collection,
        envVars: spec.envVars,
        runtimeVariables: spec.runtimeVariables,
        processEnvVars: spec.processEnvVars,
        cookies: spec.cookies
      });
      contexts.set(group.id, context);
      if (group.setupItems.length) {
        const outcome = await runItemsInOrder({ engine, context, items: group.setupItems, stopOnFailure: true });
        if (outcome.failed) {
          const failure = outcome.results.find((result) => !result.ok);
          throw new Error(`Setup failed (${failure.name}: ${failure.error}), so capacity couldn't be measured.`);
        }
      }
      Object.assign(rawGroups[group.index], { envVars: context.envVars, runtimeVariables: context.runtimeVariables });
    }
    return await measureCapacity({ spec: { ...spec, groups: rawGroups }, workerCount, workerScript });
  } finally {
    for (const group of perTest) {
      if (group.teardownItems.length && contexts.has(group.id)) {
        await runItemsInOrder({ engine, context: contexts.get(group.id), items: group.teardownItems }).catch(() => {});
      }
    }
  }
};

module.exports = { estimateCapacity, USERS_PER_WORKER, WARM_UP_MS, MEASURE_MS };
