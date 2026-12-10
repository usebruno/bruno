/**
 * Capacity calibration worker (runs in a worker thread).
 *
 * Creates a few virtual users and runs the collection a handful of times, so
 * the estimator can measure what one user costs on this machine. All workers
 * run at once, so slower (efficiency) cores are part of the measurement.
 */
// Before anything loads @usebruno/js: Safe Mode scripts load only the libraries they use.
const quickJsSandbox = require('../engine/quickjs/install');

quickJsSandbox.installLazyQuickJs();
const { parentPort, workerData } = require('node:worker_threads');
const { performance: perf } = require('node:perf_hooks');
const { cloneDeep } = require('lodash');
const { createEngine } = require('../engine');
const { createExecutionContext } = require('../engine/context');
const { createSnapshotSettingsProvider, createSnapshotOAuth2Provider } = require('../engine/snapshot-adapters');
const { runItemsInOrder } = require('./setup-teardown');
const { createRowPicker } = require('./data-file');
const { normalizeGroups, assignmentCycle, groupForUser } = require('./groups');

const QUICK_OPTIONS = { runScripts: false, runPostResponseVars: false, runAssertions: false, runTests: false, parseResponseBody: false };
const SCENARIO_OPTIONS = { runScripts: true, runPostResponseVars: true, runAssertions: true, runTests: true, parseResponseBody: true };

const { spec, workerIndex, workerCount, usersPerWorker } = workerData;
quickJsSandbox.setSandboxStrategy(spec.sharedSandbox ? 'shared' : 'lazy');
const options = spec.mode === 'quick' ? QUICK_OPTIONS : SCENARIO_OPTIONS;

const engine = createEngine({
  settings: createSnapshotSettingsProvider(spec.settings),
  events: { emit: () => {} },
  oauth2: createSnapshotOAuth2Provider(spec.oauth2Tokens)
});

const users = [];
let requestsSent = 0;
let failures = 0;
let lastError = null;

// Calibration users follow the same group mix as the real run.
const groups = normalizeGroups(spec);
const cycle = assignmentCycle(groups);

const createUser = async (localIndex) => {
  const group = groups[groupForUser(cycle, localIndex * workerCount + workerIndex + 1)];
  const context = createExecutionContext({
    collection: spec.collection,
    envVars: group.envVars || spec.envVars,
    runtimeVariables: group.runtimeVariables || spec.runtimeVariables,
    processEnvVars: spec.processEnvVars,
    cookies: spec.cookies
  });
  context.runtimeVariables.__vu = localIndex * workerCount + workerIndex + 1;
  context.runtimeVariables.__iteration = 0;
  const picker = createRowPicker({ data: spec.data, workerIndex, workerCount });
  if (picker) Object.assign(context.runtimeVariables, picker.forUser(context.runtimeVariables.__vu));
  const user = { context, group, prepared: null, iterations: 0 };
  // Per-user setup (for example a login) so the measured requests run as they would in the test.
  if (group.setupScope === 'user' && group.setupItems.length) {
    await runItemsInOrder({ engine, context, items: group.setupItems, stopOnFailure: true });
  }
  if (spec.mode === 'quick') {
    user.prepared = [];
    for (const item of group.items) {
      user.prepared.push({ name: item.name, prepared: await engine.prepare({ item: cloneDeep(item), context, options }) });
    }
  }
  return user;
};

const recordResult = (result) => {
  requestsSent += 1;
  if (result.errorKind || result.cancelled) {
    failures += 1;
    lastError = result.error || lastError;
  }
};

// One iteration for one user; returns its wall-clock duration in ms.
const runIteration = async (user) => {
  user.context.runtimeVariables.__iteration = user.iterations;
  const startedAt = performance.now();
  if (spec.mode === 'quick') {
    for (const entry of user.prepared) {
      recordResult(await engine.send({ prepared: entry.prepared, context: user.context, options }));
    }
  } else {
    for (const item of user.group.items) {
      recordResult(await engine.runRequest({ item: cloneDeep(item), context: user.context, options }));
    }
  }
  user.iterations += 1;
  return performance.now() - startedAt;
};

parentPort.on('message', async (message) => {
  try {
    if (message.type === 'create-users') {
      for (let index = 0; index < usersPerWorker; index++) users.push(await createUser(index));
      // One warm-up iteration per user, one at a time, so its duration reflects
      // the server's response time rather than contention between users.
      const warmUpDurations = [];
      for (const user of users) warmUpDurations.push(await runIteration(user));
      parentPort.postMessage({ type: 'users-ready', warmUpDurations });
    } else if (message.type === 'measure') {
      const before = { requestsSent, failures };
      // Time this worker's thread was busy, which on a slower core is longer
      // for the same work, so efficiency cores are reflected in the result.
      const loopBefore = perf.eventLoopUtilization();
      let iterations = 0;
      // Every user loops until the deadline: long enough for the code to warm up
      // and for the worker to reach steady state, as in a real run.
      const deadline = performance.now() + message.durationMs;
      await Promise.all(users.map(async (user) => {
        while (performance.now() < deadline) {
          await runIteration(user);
          iterations += 1;
        }
      }));
      const loop = perf.eventLoopUtilization(loopBefore);
      parentPort.postMessage({
        type: 'measured',
        iterations,
        busyMs: loop.active,
        requestsSent,
        failures,
        measuredFailures: failures - before.failures,
        lastError
      });
    }
  } catch (error) {
    parentPort.postMessage({ type: 'failed', message: error.message });
  }
});

parentPort.postMessage({ type: 'ready' });
