/**
 * Load-test coordinator.
 *
 * Splits the run across worker threads, starts them together at a shared
 * future time, merges their per-second metrics, streams progress to the host,
 * and builds the final report. It is host-agnostic: the caller supplies `send`
 * (to the main process) and calls `stop()`.
 */
const { chooseWorkers, normalizeCpuLimit } = require('./cpu-limit');
const os = require('node:os');
const path = require('node:path');
const { Worker } = require('node:worker_threads');
const { validateProfile, totalDurationSec, peakVirtualUsers, isFiniteProfile, plannedIterations, peakRequestRate } = require('./profile');
const { createInterval, mergeInterval, combineRequests, summarizeRequestStats } = require('./metrics');
const { summarize } = require('./histogram');
const { evaluateThresholds } = require('./thresholds');
const { describeWorkerError } = require('./worker-errors');
const { runItemsInOrder } = require('./setup-teardown');
const { createEngine } = require('../engine');
const { createExecutionContext } = require('../engine/context');
const { createSnapshotSettingsProvider, createSnapshotOAuth2Provider } = require('../engine/snapshot-adapters');
const { rawGroupsOf, normalizeGroups, requestsPerRun } = require('./groups');

// Gap between the last worker becoming ready and the shared start time.
const START_DELAY_MS = 250;
// A worker busy for more than this share of a second can't start work on time.
const SATURATION_LOOP_UTILIZATION = 0.9;
const PROGRESS_INTERVAL_MS = 1000;
const MAX_REQUESTS_PER_SECOND_BREAKDOWN = 20;

const TOTAL_MEMORY_MB = os.totalmem() / (1024 * 1024);
const cpuCount = () => (typeof os.availableParallelism === 'function' ? os.availableParallelism() : os.cpus().length);

// CPU and memory of the load generator itself (this process and its worker threads).
const createMachineSampler = () => {
  let lastCpu = process.cpuUsage();
  let lastAt = process.hrtime.bigint();
  const peak = { cpuPercent: 0, memoryMb: 0 };
  return {
    sample: () => {
      const cpu = process.cpuUsage();
      const now = process.hrtime.bigint();
      const elapsedMicros = Number(now - lastAt) / 1000;
      const usedMicros = (cpu.user - lastCpu.user) + (cpu.system - lastCpu.system);
      lastCpu = cpu;
      lastAt = now;
      const cpuPercent = elapsedMicros > 0 ? Math.min(100, (usedMicros / (elapsedMicros * cpuCount())) * 100) : 0;
      const memoryMb = process.memoryUsage().rss / (1024 * 1024);
      peak.cpuPercent = Math.max(peak.cpuPercent, cpuPercent);
      peak.memoryMb = Math.max(peak.memoryMb, memoryMb);
      return { cpuPercent, memoryMb, memoryPercent: (memoryMb / TOTAL_MEMORY_MB) * 100 };
    },
    peak: () => ({ ...peak, memoryPercent: (peak.memoryMb / TOTAL_MEMORY_MB) * 100 })
  };
};

// Average time a request spent on this machine (scripts, tests, waiting for the CPU), outside the network round trip.
const clientMsPerRequest = (interval) => (interval.clientRequests ? interval.clientMs / interval.clientRequests : null);

const latencySummary = (histogram) => {
  const { min, mean, p50, p90, p95, p99, max } = summarize(histogram);
  return { min, mean, p50, p90, p95, p99, max };
};

// Script execution is CPU-bound, so virtual users are spread across workers.
// The CPU limit decides how many: see cpu-limit.js.

const createCoordinator = ({ spec, send, workerScript = path.join(__dirname, 'worker.js'), workerCount }) => {
  validateProfile(spec.profile);
  const peak = peakVirtualUsers(spec.profile);
  const cpuLimit = normalizeCpuLimit(spec.cpuLimit);
  const workerChoice = chooseWorkers({ cpuLimit, peakUsers: peak, maxWorkers: spec.maxWorkers, busyCores: spec.busyCoresAtStart || 0 });
  const count = workerCount || workerChoice.count;

  const totals = createInterval();
  const groups = normalizeGroups(spec);
  const multipleGroups = groups.length > 1;
  const requestList = groups.flatMap((group) => group.requests);
  // Per-request totals in run order, then anything unexpected.
  const summarizeByRequest = (durationSec) => {
    const order = new Map(requestList.map((entry, index) => [entry.label, index]));
    return Object.entries(totals.requests)
      .map(([name, stats]) => {
        const entry = requestList.find((request) => request.label === name);
        return { name, method: entry?.method || null, group: entry?.group || null, ...summarizeRequestStats(stats, durationSec) };
      })
      .sort((a, b) => (order.get(a.name) ?? 1e9) - (order.get(b.name) ?? 1e9));
  };
  const seconds = new Map();
  const workerState = Array.from({ length: count }, () => ({ status: 'starting', lastSeq: -1, activeVirtualUsers: 0, gaps: 0 }));
  const warnings = [];
  const iterationsByVirtualUser = {};
  const groupByVirtualUser = {};
  let sendersCreated = 0;
  const saturatedSeconds = new Set();
  const machine = createMachineSampler();
  const machineBySecond = new Map();
  let workers = [];
  let startAt = null;
  let progressTimer = null;
  let finished = false;
  let stopRequested = false;

  // Setup and teardown, per group: once per test here, or once per user in the workers.
  const setupAbort = new AbortController();
  const hasSetupOrTeardown = groups.some((group) => group.setupItems.length || group.teardownItems.length);
  const setupState = Object.fromEntries(groups.map((group) => [group.id, {
    context: null,
    setup: null,
    teardown: null,
    perUser: { setup: { runs: 0, failures: 0, sampleError: null }, teardown: { runs: 0, failures: 0, sampleError: null } }
  }]));
  let skippedTest = false;
  const addPerUser = (target, stats) => {
    if (!stats) return;
    target.runs += stats.runs;
    target.failures += stats.failures;
    if (!target.sampleError && stats.sampleError) target.sampleError = stats.sampleError;
  };
  const freshContext = () => createExecutionContext({
    collection: spec.collection,
    envVars: spec.envVars,
    runtimeVariables: spec.runtimeVariables,
    processEnvVars: spec.processEnvVars,
    cookies: spec.cookies
  });
  // One entry per group; with a single group the entry's fields are also at the top level (older shape).
  const setupTeardownReport = () => {
    if (!hasSetupOrTeardown) return null;
    const entries = groups.map((group) => {
      const state = setupState[group.id];
      const perUser = group.setupScope === 'user';
      return {
        id: group.id,
        name: group.name,
        scope: group.setupScope,
        setup: group.setupItems.length ? (perUser ? { names: group.setupItems.map((item) => item.name), ...state.perUser.setup } : state.setup) : null,
        teardown: group.teardownItems.length ? (perUser ? { names: group.teardownItems.map((item) => item.name), ...state.perUser.teardown } : state.teardown) : null
      };
    }).filter((entry) => entry.setup || entry.teardown);
    return multipleGroups ? { groups: entries, skippedTest } : { ...entries[0], groups: entries, skippedTest };
  };
  const createSetupEngine = () => createEngine({
    settings: createSnapshotSettingsProvider(spec.settings),
    events: { emit: () => {} },
    oauth2: createSnapshotOAuth2Provider(spec.oauth2Tokens)
  });

  const addWarning = (message) => {
    if (warnings.length < 50 && !warnings.includes(message)) warnings.push(message);
  };

  const elapsedSec = () => (startAt ? Math.max(0, (Date.now() - startAt) / 1000) : 0);

  const activeInSecond = (interval) => Object.values(interval.activeByWorker || {}).reduce((sum, value) => sum + value, 0);

  const secondSummary = (second, interval) => {
    const overall = combineRequests(interval);
    const failed = overall.httpErrors + overall.transportErrors + overall.scriptErrors;
    const byRequest = {};
    Object.entries(interval.requests).slice(0, MAX_REQUESTS_PER_SECOND_BREAKDOWN).forEach(([name, stats]) => {
      const requestFailed = stats.httpErrors + stats.transportErrors + stats.scriptErrors;
      byRequest[name] = {
        rps: stats.count,
        errorRate: stats.count ? requestFailed / stats.count : 0,
        latency: latencySummary(stats.latency)
      };
    });
    const latency = latencySummary(overall.latency);
    return {
      second,
      rps: overall.count,
      p95: latency.p95,
      latency,
      failed,
      errorRate: overall.count ? failed / overall.count : 0,
      checksFailed: overall.checksFailed,
      activeVirtualUsers: activeInSecond(interval),
      machine: machineBySecond.get(second) || null,
      saturated: saturatedSeconds.has(second),
      byRequest
    };
  };

  const onInterval = (workerIndex, message) => {
    const worker = workerState[workerIndex];
    if (message.seq !== worker.lastSeq + 1) worker.gaps += 1;
    worker.lastSeq = message.seq;
    worker.activeVirtualUsers = message.data.activeVirtualUsers;

    mergeInterval(totals, message.data);
    const bucket = seconds.get(message.second) || createInterval();
    mergeInterval(bucket, message.data);
    // Per-second concurrency uses each worker's peak in that second, so short bursts aren't missed.
    const previousPeak = bucket.activeByWorker?.[workerIndex] || 0;
    bucket.activeByWorker = { ...(bucket.activeByWorker || {}), [workerIndex]: Math.max(previousPeak, message.data.peakActiveVirtualUsers ?? message.data.activeVirtualUsers) };
    seconds.set(message.second, bucket);

    if (message.data.loopUtilization > SATURATION_LOOP_UTILIZATION) {
      saturatedSeconds.add(message.second);
      addWarning('This machine was saturated during the run (a worker was busy more than 90% of the time). Response times in the marked seconds include client-side delay.');
    }
  };

  const emitProgress = () => {
    const overall = combineRequests(totals);
    const latestSecond = Math.max(-1, ...seconds.keys());
    const machineNow = machine.sample();
    if (latestSecond >= 0) machineBySecond.set(latestSecond, machineNow);
    send({
      type: 'progress',
      elapsedSec: elapsedSec(),
      // Finite profiles end when their iterations are done, so they have no planned duration.
      durationSec: isFiniteProfile(spec.profile) ? null : totalDurationSec(spec.profile),
      iterations: { completed: totals.iterationsCompleted, planned: plannedIterations(spec.profile) },
      activeVirtualUsers: workerState.reduce((sum, worker) => sum + worker.activeVirtualUsers, 0),
      totals: { ...summarizeRequestStats(overall, elapsedSec()), clientMsPerRequest: clientMsPerRequest(totals) },
      requested: { virtualUsers: peak, requestsPerSecond: spec.profile.type === 'arrival-rate' ? peakRequestRate(spec.profile) : null },
      byRequest: summarizeByRequest(elapsedSec()),
      latest: latestSecond >= 0 ? secondSummary(latestSecond, seconds.get(latestSecond)) : null,
      machine: { ...machineNow, peakCpuPercent: machine.peak().cpuPercent, peakMemoryMb: machine.peak().memoryMb, peakMemoryPercent: machine.peak().memoryPercent, totalMemoryMb: TOTAL_MEMORY_MB, cpuLimit, workers: count, workerChoice },
      warnings
    });
  };

  const summarizeVirtualUsers = (timeline) => {
    const counts = Object.values(iterationsByVirtualUser);
    const peakActive = Math.max(0, ...timeline.map((point) => point.activeVirtualUsers));
    return {
      configured: peak,
      peakActive,
      started: counts.length,
      iterationsPerUser: counts.length
        ? {
            min: Math.min(...counts),
            avg: counts.reduce((sum, count) => sum + count, 0) / counts.length,
            max: Math.max(...counts)
          }
        : null
    };
  };

  // For closed models: if every user was busy, throughput should match
  // users × requests per iteration ÷ (iteration time + think time).
  const throughputCheck = (timeline, peakActive) => {
    if (!['fixed', 'ramp'].includes(spec.profile.type) || !peakActive) return null;
    const iteration = summarize(totals.iterationDuration);
    if (!iteration.mean) return null;
    // Skip the first and last (partial) seconds when there are enough of them.
    const candidates = timeline.length > 3 ? timeline.slice(1, -1) : timeline;
    const steady = candidates.filter((point) => point.activeVirtualUsers >= peakActive * 0.95);
    if (!steady.length) return null;
    const requestsPerIteration = requestsPerRun(groups);
    const cycleSec = (iteration.mean + (spec.thinkTimeMs || 0)) / 1000;
    const expectedRps = (peakActive * requestsPerIteration) / cycleSec;
    const observedRps = steady.reduce((sum, point) => sum + point.rps, 0) / steady.length;
    return { users: peakActive, requestsPerIteration, meanIterationMs: iteration.mean, thinkTimeMs: spec.thinkTimeMs || 0, expectedRps, observedRps, ratio: observedRps / expectedRps };
  };

  const buildReport = () => {
    const durationSec = Math.max(elapsedSec(), 1e-3);
    const overall = summarizeRequestStats(combineRequests(totals), durationSec);
    const byRequest = summarizeByRequest(durationSec);
    const timeline = [...seconds.keys()].sort((a, b) => a - b).map((second) => secondSummary(second, seconds.get(second)));
    const virtualUsers = summarizeVirtualUsers(timeline);
    const crashed = workerState.filter((worker) => worker.status === 'crashed').length;
    if (crashed) addWarning(`${crashed} worker(s) stopped unexpectedly; the report covers what they reported before stopping.`);
    if (workerState.some((worker) => worker.gaps)) addWarning('Some interval reports were missing; totals may be incomplete.');

    return {
      mode: spec.mode,
      profile: spec.profile,
      startedAt: startAt,
      durationSec,
      stoppedEarly: stopRequested,
      data: spec.data ? { name: spec.data.name, rows: spec.data.rows.length, columns: spec.data.columns, mode: spec.data.mode } : null,
      setupTeardown: setupTeardownReport(),
      groups: multipleGroups
        ? groups.map((group) => ({
            id: group.id,
            name: group.name,
            share: group.share,
            requests: group.items.map((item) => item.name),
            usersStarted: Object.values(groupByVirtualUser).filter((id) => id === group.id).length
          }))
        : null,
      workers: { count, crashed },
      totals: {
        ...overall,
        iterationsStarted: totals.iterationsStarted,
        iterationsCompleted: totals.iterationsCompleted,
        droppedStarts: totals.droppedStarts,
        schedulingLateness: summarize(totals.schedulingLateness),
        iterationDuration: summarize(totals.iterationDuration),
        iterationsPlanned: plannedIterations(spec.profile),
        clientMsPerRequest: clientMsPerRequest(totals)
      },
      requested: { virtualUsers: peak, requestsPerSecond: spec.profile.type === 'arrival-rate' ? peakRequestRate(spec.profile) : null },
      senders: spec.profile.type === 'arrival-rate' ? { created: sendersCreated, max: peak } : null,
      burst: spec.profile.type === 'burst' && totals.firstIterationStartMs !== null
        ? {
            users: peak,
            firstStartMs: totals.firstIterationStartMs,
            lastStartMs: totals.lastIterationStartMs,
            startSpreadMs: totals.lastIterationStartMs - totals.firstIterationStartMs
          }
        : null,
      requests: requestList,
      byRequest,
      machine: { peakCpuPercent: machine.peak().cpuPercent, peakMemoryMb: machine.peak().memoryMb, peakMemoryPercent: machine.peak().memoryPercent, totalMemoryMb: TOTAL_MEMORY_MB, cores: cpuCount(), cpuLimit, workers: count, workerChoice },
      virtualUsers,
      throughputCheck: throughputCheck(timeline, virtualUsers.peakActive),
      timeline,
      thresholds: evaluateThresholds(spec.thresholds || [], overall),
      warnings
    };
  };

  // Once-per-test teardown, per group, after every worker has finished, with that group's setup variables.
  const runTestTeardown = async () => {
    const pending = groups.filter((group) => group.setupScope === 'test' && group.teardownItems.length);
    if (!pending.length) return;
    send({ type: 'phase', phase: 'teardown' });
    for (const group of pending) {
      const state = setupState[group.id];
      try {
        state.teardown = await runItemsInOrder({ engine: createSetupEngine(), context: state.context || freshContext(), items: group.teardownItems });
        if (state.teardown.failed) addWarning(`A teardown request failed${multipleGroups ? ` (${group.name})` : ''}.`);
      } catch (error) {
        state.teardown = { results: [], failed: true, error: error.message };
        addWarning(`Teardown failed${multipleGroups ? ` (${group.name})` : ''}: ${error.message}`);
      }
    }
  };

  const maybeFinish = () => {
    if (finished) return;
    if (!workerState.every((worker) => worker.status === 'done' || worker.status === 'crashed')) return;
    finished = true;
    clearInterval(progressTimer);
    emitProgress();
    runTestTeardown().finally(() => send({ type: 'complete', report: buildReport() }));
  };

  // Workers load and prepare their users first; the start time is only set
  // once all of them are ready, so a slow-starting worker can't begin late.
  const releaseWorkers = () => {
    if (startAt !== null) return;
    if (!workerState.every((worker) => worker.status !== 'starting')) return;
    startAt = Date.now() + START_DELAY_MS;
    workers.forEach((worker, workerIndex) => {
      if (workerState[workerIndex].status === 'running') worker.postMessage({ type: 'start', startAt });
    });
    send({ type: 'started', startAt, workers: count, peakVirtualUsers: peak });
  };

  // Once-per-test setup, per group: runs before any worker starts. Variables a
  // group's setup sets reach that group's users. If any setup fails, the test is
  // skipped and every teardown still runs.
  const runTestSetup = async () => {
    const pending = groups.filter((group) => group.setupScope === 'test' && group.setupItems.length);
    if (!pending.length) return { workerSpec: spec, ok: true };
    send({ type: 'phase', phase: 'setup' });
    const rawGroups = rawGroupsOf(spec).map((group) => ({ ...group }));
    for (const group of pending) {
      const state = setupState[group.id];
      state.context = freshContext();
      state.setup = await runItemsInOrder({ engine: createSetupEngine(), context: state.context, items: group.setupItems, signal: setupAbort.signal, stopOnFailure: true });
      if (state.setup.failed || setupAbort.signal.aborted) return { ok: false };
      Object.assign(rawGroups[group.index], { envVars: state.context.envVars, runtimeVariables: state.context.runtimeVariables });
    }
    return { ok: true, workerSpec: { ...spec, groups: rawGroups } };
  };

  const finishWithoutLoad = async (reason) => {
    finished = true;
    skippedTest = true;
    addWarning(reason);
    await runTestTeardown();
    send({ type: 'complete', report: buildReport() });
  };

  const startWorkers = (workerSpec) => {
    workers = workerState.map((state, workerIndex) => {
      const worker = new Worker(workerScript, { workerData: { spec: workerSpec, workerIndex, workerCount: count } });
      worker.on('message', (message) => {
        switch (message.type) {
          case 'ready':
            state.status = 'running';
            releaseWorkers();
            break;
          case 'interval':
            onInterval(workerIndex, message);
            break;
          case 'warning':
            addWarning(message.message);
            break;
          case 'fatal':
            addWarning(message.message);
            state.status = 'crashed';
            releaseWorkers();
            maybeFinish();
            break;
          case 'done':
            // Finished only on acknowledgement, after its final interval.
            Object.assign(iterationsByVirtualUser, message.iterationsByVirtualUser);
            Object.assign(groupByVirtualUser, message.groupByVirtualUser);
            sendersCreated += message.sendersCreated || 0;
            Object.entries(message.setupStatsByGroup || {}).forEach(([groupId, stats]) => {
              if (!setupState[groupId]) return;
              addPerUser(setupState[groupId].perUser.setup, stats.setup);
              addPerUser(setupState[groupId].perUser.teardown, stats.teardown);
            });
            state.status = 'done';
            maybeFinish();
            break;
        }
      });
      worker.on('error', (error) => {
        addWarning(`Worker ${workerIndex} failed: ${describeWorkerError(error, spec)}`);
        state.status = 'crashed';
        releaseWorkers();
        maybeFinish();
      });
      worker.on('exit', () => {
        if (state.status !== 'done') {
          state.status = 'crashed';
          releaseWorkers();
          maybeFinish();
        }
      });
      return worker;
    });

    progressTimer = setInterval(emitProgress, PROGRESS_INTERVAL_MS);
  };

  const start = () => {
    runTestSetup()
      .then(({ ok, workerSpec }) => {
        if (!ok) return finishWithoutLoad(stopRequested ? 'Stopped during setup; the test did not run.' : 'Setup failed, so the test was skipped. Teardown still ran.');
        if (stopRequested) return finishWithoutLoad('Stopped during setup; the test did not run.');
        startWorkers(workerSpec);
      })
      .catch((error) => finishWithoutLoad(`Setup failed: ${error.message}. The test was skipped.`));
  };

  const stop = () => {
    stopRequested = true;
    setupAbort.abort();
    workers.forEach((worker) => worker.postMessage({ type: 'stop' }));
  };

  return { start, stop };
};

module.exports = { createCoordinator };
