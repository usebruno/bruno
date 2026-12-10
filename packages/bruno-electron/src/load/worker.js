/**
 * Load-test worker (runs in a worker thread).
 *
 * Owns a share of the virtual users. Each virtual user has its own execution
 * context (variables, cookies, collection snapshot), and the worker reports
 * merged metrics to the coordinator once per second. Nothing is kept only here:
 * if the worker dies, every interval already sent is safe.
 */
// Before anything loads @usebruno/js: Safe Mode scripts load only the libraries they use.
const quickJsSandbox = require('../engine/quickjs/install');

quickJsSandbox.installLazyQuickJs();
const { parentPort, workerData } = require('node:worker_threads');
const { monitorEventLoopDelay, performance: perf } = require('node:perf_hooks');
const { cloneDeep } = require('lodash');
const { createEngine } = require('../engine');
const { createExecutionContext } = require('../engine/context');
const { createSnapshotSettingsProvider, createSnapshotOAuth2Provider } = require('../engine/snapshot-adapters');
const { splitEvenly, targetVirtualUsers, totalDurationSec, isFiniteProfile, requestRateAt, peakVirtualUsers } = require('./profile');
const { createInterval, recordRequest } = require('./metrics');
const { record } = require('./histogram');
const { runItemsInOrder } = require('./setup-teardown');
const { createRowPicker } = require('./data-file');
const { normalizeGroups, assignmentCycle, groupForUser, requestsPerRun } = require('./groups');

const DEFAULT_THINK_TIME_JITTER = 0.2;

const QUICK_OPTIONS = { runScripts: false, runPostResponseVars: false, runAssertions: false, runTests: false, parseResponseBody: false };
const SCENARIO_OPTIONS = { runScripts: true, runPostResponseVars: true, runAssertions: true, runTests: true, parseResponseBody: true };
const MANAGER_TICK_MS = 100;

const { spec, workerIndex, workerCount } = workerData;
quickJsSandbox.setSandboxStrategy(spec.sharedSandbox ? 'shared' : 'lazy');
// Set by the coordinator once every worker is ready, so all of them start together.
let startAt = Number.MAX_SAFE_INTEGER;
let resolveStartAt;
const startAtReceived = new Promise((resolve) => {
  resolveStartAt = resolve;
});
const { profile, mode } = spec;
const options = mode === 'quick' ? QUICK_OPTIONS : SCENARIO_OPTIONS;

const engine = createEngine({
  settings: createSnapshotSettingsProvider(spec.settings),
  events: { emit: () => {} },
  oauth2: createSnapshotOAuth2Provider(spec.oauth2Tokens)
});

const runAbort = new AbortController();
const loopDelay = monitorEventLoopDelay({ resolution: 10 });
loopDelay.enable();
let lastLoopUtilization = perf.eventLoopUtilization();

let state = 'waiting'; // waiting → running → stopping → finished
let interval = createInterval();
let seq = 0;
let activeVirtualUsers = 0;
let inFlightIterations = 0;
// Iteration data: each user starts with its own row; per-run modes swap rows each run.
const rowPicker = createRowPicker({ data: spec.data, workerIndex, workerCount });
// User groups: each virtual user belongs to one group and runs only its flow.
const groups = normalizeGroups(spec);
const cycle = assignmentCycle(groups);
const anyPerUserTeardown = groups.some((group) => group.setupScope === 'user' && group.teardownItems.length);
// Per-user setup and teardown requests in flight; a graceful stop waits for them too.
let inFlightSetup = 0;
// Users whose per-user teardown has not run yet. A graceful stop waits for these too.
let pendingTeardowns = 0;
// Aborted when a graceful stop begins, so users waiting out a think time wake up and tear down.
const stopWake = new AbortController();
// Per group: { setup: { runs, failures, sampleError }, teardown: {…} }.
const setupStatsByGroup = Object.fromEntries(groups.map((group) => [group.id, {
  setup: { runs: 0, failures: 0, sampleError: null },
  teardown: { runs: 0, failures: 0, sampleError: null }
}]));
const virtualUsers = new Map();
const iterationsByVirtualUser = {};
const groupByVirtualUser = {};
const thinkTimeJitter = spec.thinkTimeJitter ?? DEFAULT_THINK_TIME_JITTER;

// Real users don't act in lockstep: vary think time by ±jitter.
const jitteredThinkTimeMs = () => {
  if (!spec.thinkTimeMs) return 0;
  return spec.thinkTimeMs * (1 + (Math.random() * 2 - 1) * thinkTimeJitter);
};

// A number that is unique across workers: 1..N.
const globalVirtualUserNumber = (localIndex) => localIndex * workerCount + workerIndex + 1;

const sleep = (ms) => new Promise((resolve) => {
  if (ms <= 0) return resolve();
  const timer = setTimeout(resolve, ms);
  runAbort.signal.addEventListener('abort', () => {
    clearTimeout(timer);
    resolve();
  }, { once: true });
});

// Think time: also ends early when a graceful stop begins.
const thinkSleep = (ms) => new Promise((resolve) => {
  if (ms <= 0 || stopWake.signal.aborted) return resolve();
  const timer = setTimeout(resolve, ms);
  const wake = () => {
    clearTimeout(timer);
    resolve();
  };
  runAbort.signal.addEventListener('abort', wake, { once: true });
  stopWake.signal.addEventListener('abort', wake, { once: true });
});

const elapsedSec = () => (Date.now() - startAt) / 1000;

const setActiveVirtualUsers = (value) => {
  activeVirtualUsers = value;
  if (value > interval.peakActiveVirtualUsers) interval.peakActiveVirtualUsers = value;
};

const flush = () => {
  interval.activeVirtualUsers = activeVirtualUsers;
  interval.peakActiveVirtualUsers = Math.max(interval.peakActiveVirtualUsers, activeVirtualUsers);
  interval.loopDelayP99Ms = loopDelay.percentile(99) / 1e6;
  loopDelay.reset();
  // Share of the second this worker's thread was busy. A single long script
  // can delay the loop without the worker being overloaded, so busyness, not
  // delay alone, decides saturation.
  const loopUtilization = perf.eventLoopUtilization(lastLoopUtilization);
  lastLoopUtilization = perf.eventLoopUtilization();
  interval.loopUtilization = loopUtilization.utilization;
  parentPort.postMessage({ type: 'interval', workerIndex, seq: seq++, second: Math.max(0, Math.floor(elapsedSec()) - 1), data: interval });
  interval = createInterval();
  interval.peakActiveVirtualUsers = activeVirtualUsers;
};

const createVirtualUser = async (localIndex, groupOverride) => {
  const id = globalVirtualUserNumber(localIndex);
  const group = groupOverride || groups[groupForUser(cycle, id)];
  // A group's once-per-test setup may have set variables; they start every user in that group.
  const context = createExecutionContext({
    collection: spec.collection,
    envVars: group.envVars || spec.envVars,
    runtimeVariables: group.runtimeVariables || spec.runtimeVariables,
    processEnvVars: spec.processEnvVars,
    cookies: spec.cookies
  });
  // Exposed to requests as {{__vu}} and {{__iteration}}, e.g. a header the server can count.
  context.runtimeVariables.__vu = id;
  context.runtimeVariables.__iteration = 0;
  if (rowPicker) Object.assign(context.runtimeVariables, rowPicker.forUser(id));
  const virtualUser = { id, group, context, active: true, prepared: null, busy: false, iterations: 0, initialised: false, setupFailed: false };
  iterationsByVirtualUser[id] = 0;
  groupByVirtualUser[id] = group.id;
  return virtualUser;
};

// Quick load prepares every selected request once per virtual user and resends them in order.
const prepareQuickRequests = async (virtualUser) => {
  const prepared = [];
  for (const item of virtualUser.group.items) {
    const entry = await engine.prepare({ item: cloneDeep(item), context: virtualUser.context, signal: runAbort.signal, options });
    const data = entry.request.data;
    if (data && typeof data === 'object' && typeof data.pipe === 'function') {
      throw new Error(`Quick load needs request bodies that can be resent (text or JSON); "${item.name}" has a file or multipart body. Turn on scripts and tests for this run.`);
    }
    prepared.push({ name: virtualUser.group.labelOf(item), prepared: entry });
  }
  virtualUser.prepared = prepared;
};

const noteResult = (stats, outcome) => {
  stats.runs += 1;
  if (outcome.failed) {
    stats.failures += 1;
    if (!stats.sampleError) {
      const failure = outcome.results.find((result) => !result.ok);
      stats.sampleError = failure ? `${failure.name}: ${failure.error}` : 'Failed';
    }
  }
};

// Per-user setup (when configured), then Quick-mode preparation. Runs once per user.
const initialiseVirtualUser = async (virtualUser) => {
  if (virtualUser.initialised) return;
  virtualUser.initialised = true;
  const { group } = virtualUser;
  if (group.setupScope === 'user' && group.teardownItems.length) {
    virtualUser.teardownPending = true;
    pendingTeardowns += 1;
  }
  if (group.setupScope === 'user' && group.setupItems.length) {
    inFlightSetup += 1;
    try {
      const outcome = await runItemsInOrder({ engine, context: virtualUser.context, items: group.setupItems, signal: runAbort.signal, stopOnFailure: true });
      noteResult(setupStatsByGroup[group.id].setup, outcome);
      if (outcome.failed) {
        virtualUser.setupFailed = true;
        return;
      }
    } finally {
      inFlightSetup -= 1;
    }
  }
  if (mode === 'quick') await prepareQuickRequests(virtualUser);
};

const releaseTeardown = (virtualUser) => {
  if (!virtualUser.teardownPending) return;
  virtualUser.teardownPending = false;
  pendingTeardowns -= 1;
};

const finishVirtualUser = async (virtualUser) => {
  if (!virtualUser.teardownPending) return;
  const { group } = virtualUser;
  inFlightSetup += 1;
  try {
    if (!runAbort.signal.aborted) {
      noteResult(setupStatsByGroup[group.id].teardown, await runItemsInOrder({ engine, context: virtualUser.context, items: group.teardownItems, signal: runAbort.signal }));
    }
  } finally {
    inFlightSetup -= 1;
    releaseTeardown(virtualUser);
  }
};

const runIteration = async (virtualUser) => {
  interval.iterationsStarted += 1;
  inFlightIterations += 1;
  virtualUser.context.runtimeVariables.__iteration = virtualUser.iterations;
  // Quick mode prepares requests once, so it keeps each user's row.
  if (rowPicker && rowPicker.mode !== 'user' && mode !== 'quick') Object.assign(virtualUser.context.runtimeVariables, rowPicker.forRun());
  const startedAt = performance.now();
  // Network time and planned delays, so the rest of the iteration can be counted as time on this machine.
  let networkMs = 0;
  let delayMs = 0;
  let requestsSent = 0;
  const noteSent = (result) => {
    requestsSent += 1;
    networkMs += result?.durationMs || 0;
  };
  // Wall-clock offset from the shared start time, used to show how close together a burst started.
  const startOffsetMs = Date.now() - startAt;
  if (interval.firstIterationStartMs === null || startOffsetMs < interval.firstIterationStartMs) interval.firstIterationStartMs = startOffsetMs;
  if (interval.lastIterationStartMs === null || startOffsetMs > interval.lastIterationStartMs) interval.lastIterationStartMs = startOffsetMs;
  try {
    if (mode === 'quick') {
      for (const entry of virtualUser.prepared) {
        if (runAbort.signal.aborted) break;
        const result = await engine.send({ prepared: entry.prepared, context: virtualUser.context, options });
        recordRequest(interval, entry.name, result);
        noteSent(result);
        if (spec.requestDelayMs) {
          await sleep(spec.requestDelayMs);
          delayMs += spec.requestDelayMs;
        }
      }
      return;
    }

    for (const item of virtualUser.group.items) {
      if (runAbort.signal.aborted) break;
      const result = await engine.runRequest({ item: cloneDeep(item), context: virtualUser.context, signal: runAbort.signal, options });
      recordRequest(interval, virtualUser.group.labelOf(item), result);
      noteSent(result);
      if (spec.requestDelayMs) {
        await sleep(spec.requestDelayMs);
        delayMs += spec.requestDelayMs;
      }
    }
  } finally {
    inFlightIterations -= 1;
    interval.iterationsCompleted += 1;
    const iterationMs = performance.now() - startedAt;
    record(interval.iterationDuration, iterationMs);
    if (requestsSent) {
      interval.clientMs += Math.max(0, iterationMs - networkMs - delayMs);
      interval.clientRequests += requestsSent;
    }
    virtualUser.iterations += 1;
    iterationsByVirtualUser[virtualUser.id] = virtualUser.iterations;
  }
};

// Closed model: each virtual user starts its next iteration when the last ends.
// This worker's share of a shared-iterations run, handed out to whichever user is free.
let sharedIterationsLeft = profile.type === 'shared-iterations'
  ? splitEvenly(profile.iterations, workerCount)[workerIndex]
  : 0;

// Whether a user may start another iteration, given how many it has done.
const claimIteration = (completed) => {
  switch (profile.type) {
    case 'burst':
      return completed < 1;
    case 'per-user-iterations':
      return completed < profile.iterations;
    case 'shared-iterations':
      if (sharedIterationsLeft <= 0) return false;
      sharedIterationsLeft -= 1;
      return true;
    default:
      return true;
  }
};

const runVirtualUserLoop = async (virtualUser) => {
  setActiveVirtualUsers(activeVirtualUsers + 1);
  try {
    await initialiseVirtualUser(virtualUser);
    if (virtualUser.setupFailed) {
      await finishVirtualUser(virtualUser);
      return;
    }
    let iterations = 0;
    // Spread first iterations over one think time so users don't start in lockstep.
    // A burst skips this: its whole point is starting together.
    if (profile.type !== 'burst' && spec.thinkTimeMs) await thinkSleep(Math.random() * spec.thinkTimeMs);
    while (virtualUser.active && state === 'running' && claimIteration(iterations)) {
      if (iterations > 0 && spec.thinkTimeMs) await thinkSleep(jitteredThinkTimeMs());
      if (state !== 'running') break;
      await runIteration(virtualUser);
      iterations += 1;
    }
    await finishVirtualUser(virtualUser);
  } catch (error) {
    parentPort.postMessage({ type: 'warning', workerIndex, message: `Virtual user ${virtualUser.id} stopped: ${error.message}` });
  } finally {
    releaseTeardown(virtualUser);
    setActiveVirtualUsers(activeVirtualUsers - 1);
    virtualUsers.delete(virtualUser.id);
  }
};

let nextLocalIndex = 0;
const startVirtualUser = async () => {
  const virtualUser = await createVirtualUser(nextLocalIndex++);
  virtualUsers.set(virtualUser.id, virtualUser);
  runVirtualUserLoop(virtualUser);
};

const runClosedModel = async () => {
  const duration = totalDurationSec(profile);
  const finite = isFiniteProfile(profile);
  while (state === 'running') {
    const elapsed = elapsedSec();
    if (elapsed >= duration) break;
    if (finite && virtualUsers.size === 0) break;

    if (!finite) {
      const target = splitEvenly(targetVirtualUsers(profile, elapsed), workerCount)[workerIndex];
      const current = [...virtualUsers.values()].filter((vu) => vu.active);
      if (current.length < target) {
        await Promise.all(Array.from({ length: target - current.length }, () => startVirtualUser()));
      } else if (current.length > target) {
        current.slice(target).forEach((vu) => (vu.active = false));
      }
    }
    await sleep(MANAGER_TICK_MS);
  }
};

// Finite profiles create every virtual user before the start time, then release them at once.
const prepareAllVirtualUsers = async () => {
  const share = splitEvenly(profile.vus, workerCount)[workerIndex];
  const created = await Promise.all(Array.from({ length: share }, (_, index) => createVirtualUser(index)));
  // Setup runs before the shared start, so a burst still starts together.
  await Promise.all(created.map((virtualUser) => initialiseVirtualUser(virtualUser)));
  return created;
};

// Open model ("requests per second"): runs start on a schedule set by the
// requested rate, whatever the response time. Each run is carried by a free
// virtual user (a "sender") from its group's pool. Pools are filled before the
// start, then grow in the background when they run short, up to the maximum.
// A run that finds no free sender is dropped and counted.
const ASSUMED_REQUEST_MS = 100; // first guess at time per request, for pre-filling pools
const POOL_HEADROOM = 2;
const GROW_SHARE = 0.5;
const LOW_FREE_SHARE = 0.2;

const averageRequestsPerRun = Math.max(1, requestsPerRun(groups));
const runsPerSecondAt = (sec) => requestRateAt(profile, sec) / averageRequestsPerRun;
const senderCap = profile.type === 'arrival-rate' ? splitEvenly(peakVirtualUsers(profile), workerCount)[workerIndex] : 0;
const pools = groups.map(() => ({ users: [], growing: null }));
const allSenders = [];
let reservedSenders = 0;
let nextSenderIndex = 0;
let busySenders = 0;

const addSenders = (groupIndex, count) => {
  const pool = pools[groupIndex];
  const toAdd = Math.min(count, Math.max(0, senderCap - reservedSenders));
  if (!toAdd || pool.growing) return pool.growing;
  reservedSenders += toAdd;
  pool.growing = Promise.all(Array.from({ length: toAdd }, async () => {
    const sender = await createVirtualUser(nextSenderIndex++, groups[groupIndex]);
    allSenders.push(sender);
    await initialiseVirtualUser(sender);
    if (!sender.setupFailed) pool.users.push(sender);
  })).finally(() => {
    pool.growing = null;
  });
  return pool.growing;
};

// Before the start: enough senders for the first seconds at an assumed response time, with headroom.
const prefillSenders = async () => {
  const earlyRuns = Math.max(...[0, 1, 2, 5, 10].map((sec) => runsPerSecondAt(sec)));
  const wanted = Math.ceil((earlyRuns * averageRequestsPerRun * ASSUMED_REQUEST_MS / 1000) * POOL_HEADROOM / workerCount);
  const counts = groups.map(() => 0);
  for (let index = 0; index < Math.max(wanted, 1); index += 1) counts[cycle[(index * workerCount + workerIndex) % cycle.length]] += 1;
  await Promise.all(counts.map((count, groupIndex) => (count ? addSenders(groupIndex, count) : null)));
};

const startScheduledRun = (groupIndex) => {
  const pool = pools[groupIndex];
  const sender = pool.users.find((vu) => !vu.busy);
  const freeAfter = pool.users.filter((vu) => !vu.busy).length - (sender ? 1 : 0);
  if (!pool.growing && (!sender || freeAfter < pool.users.length * LOW_FREE_SHARE)) {
    addSenders(groupIndex, Math.max(2, Math.ceil(pool.users.length * GROW_SHARE)));
  }
  if (!sender) {
    interval.droppedStarts += 1;
    return;
  }
  sender.busy = true;
  busySenders += 1;
  setActiveVirtualUsers(busySenders);
  runIteration(sender).finally(() => {
    sender.busy = false;
    busySenders -= 1;
    setActiveVirtualUsers(busySenders);
  });
};

const runArrivalRate = async () => {
  const duration = totalDurationSec(profile);
  const firstRate = Math.max(runsPerSecondAt(0), 0.001);
  // Workers interleave their starts: worker i begins i global gaps after the start.
  let nextAt = startAt + Math.min(1000, (workerIndex * 1000) / firstRate);
  let tick = 0;
  while (state === 'running') {
    const sec = (nextAt - startAt) / 1000;
    if (sec >= duration) break;
    const perWorker = runsPerSecondAt(sec) / workerCount;
    if (!(perWorker > 0)) {
      nextAt += 100;
      continue;
    }
    await sleep(nextAt - Date.now());
    if (state !== 'running') break;
    record(interval.schedulingLateness, Math.max(0, Date.now() - nextAt));
    startScheduledRun(cycle[(tick * workerCount + workerIndex) % cycle.length]);
    tick += 1;
    nextAt += 1000 / perWorker;
  }
  // Per-user teardown once every sender is idle (and any still logging in has finished).
  await Promise.all(pools.map((pool) => pool.growing));
  if (anyPerUserTeardown) {
    while (busySenders > 0 && !runAbort.signal.aborted) await sleep(20);
    await Promise.all(allSenders.filter((vu) => !vu.setupFailed).map((vu) => finishVirtualUser(vu)));
  }
};

const gracefulStop = async () => {
  if (state === 'stopping' || state === 'finished') return;
  state = 'stopping';
  virtualUsers.forEach((vu) => (vu.active = false));
  stopWake.abort();
  // Let woken users reach their teardown before checking what is still running.
  await new Promise((resolve) => setTimeout(resolve, 0));
  const deadline = Date.now() + (spec.gracefulStopSec ?? 10) * 1000;
  while ((inFlightIterations > 0 || inFlightSetup > 0 || pendingTeardowns > 0) && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  runAbort.abort();
  while (inFlightIterations > 0 || inFlightSetup > 0) {
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  state = 'finished';
};

const main = async () => {
  let preparedUsers = null;
  try {
    if (isFiniteProfile(profile)) preparedUsers = await prepareAllVirtualUsers();
    if (profile.type === 'arrival-rate') await prefillSenders();
  } catch (error) {
    parentPort.postMessage({ type: 'fatal', workerIndex, message: error.message });
    return;
  }

  parentPort.postMessage({ type: 'ready', workerIndex });
  startAt = await startAtReceived;
  await new Promise((resolve) => setTimeout(resolve, Math.max(0, startAt - Date.now())));
  if (state === 'waiting') state = 'running';
  const flushTimer = setInterval(flush, 1000);

  try {
    if (preparedUsers) {
      preparedUsers.forEach((vu) => virtualUsers.set(vu.id, vu));
      preparedUsers.forEach((vu) => runVirtualUserLoop(vu));
      await runClosedModel();
    } else if (profile.type === 'arrival-rate') {
      await runArrivalRate();
    } else {
      await runClosedModel();
    }
  } catch (error) {
    parentPort.postMessage({ type: 'warning', workerIndex, message: error.message });
  }

  await gracefulStop();
  clearInterval(flushTimer);
  flush();
  parentPort.postMessage({ type: 'done', workerIndex, lastSeq: seq - 1, iterationsByVirtualUser, groupByVirtualUser, setupStatsByGroup, sendersCreated: allSenders.length });
};

parentPort.on('message', (message) => {
  if (message?.type === 'start') resolveStartAt(message.startAt);
  if (message?.type === 'stop') {
    resolveStartAt(Date.now());
    gracefulStop();
  }
});

main();
