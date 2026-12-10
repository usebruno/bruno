/**
 * How much of this machine a load test may use.
 *
 * Each worker thread runs on at most about one core, so a lower share is
 * enforced by the number of workers: 50% of an 8-core machine is 4 workers.
 * "100" (the default) keeps one core free for the app and the coordinator.
 */
const os = require('node:os');
const { execSync } = require('node:child_process');

const CPU_LIMITS = [25, 50, 75, 100];
// Default: no cap. The run still uses below-normal priority, so the machine stays usable.
const DEFAULT_CPU_LIMIT = 100;

const cpuCount = () => (typeof os.availableParallelism === 'function' ? os.availableParallelism() : os.cpus().length);

const normalizeCpuLimit = (value) => (CPU_LIMITS.includes(Number(value)) ? Number(value) : DEFAULT_CPU_LIMIT);

// Experiment: BRUNO_LOAD_MAX_WORKERS=4 caps the workers (set it when launching the app).
const maxWorkersFromEnv = () => {
  const value = Number(process.env.BRUNO_LOAD_MAX_WORKERS);
  return Number.isInteger(value) && value >= 1 ? value : Infinity;
};

// Performance cores on hybrid CPUs (Apple Silicon reports them); null where unknown.
let performanceCoresCache;
const performanceCores = () => {
  if (performanceCoresCache !== undefined) return performanceCoresCache;
  performanceCoresCache = null;
  if (process.platform === 'darwin') {
    try {
      const levels = Number(execSync('sysctl -n hw.nperflevels', { encoding: 'utf8', timeout: 1000 }).trim());
      const fast = Number(execSync('sysctl -n hw.perflevel0.physicalcpu', { encoding: 'utf8', timeout: 1000 }).trim());
      if (levels > 1 && fast > 0) performanceCoresCache = fast;
    } catch {
      // Intel Macs and older systems: no performance levels.
    }
  }
  return performanceCoresCache;
};

// Cores other programs were using over the last `ms`, from the OS's per-core idle counters.
const measureBusyCores = (ms = 500) => new Promise((resolve) => {
  const totals = (cpus) => cpus.map(({ times }) => ({ idle: times.idle, all: Object.values(times).reduce((sum, value) => sum + value, 0) }));
  const before = totals(os.cpus());
  setTimeout(() => {
    const after = totals(os.cpus());
    const busy = after.reduce((sum, core, index) => {
      const all = core.all - (before[index]?.all ?? 0);
      return all > 0 ? sum + (1 - (core.idle - (before[index]?.idle ?? 0)) / all) : sum;
    }, 0);
    resolve(Math.max(0, busy));
  }, ms);
});

/**
 * Workers for a run.
 * - Auto (default): the performance cores where the OS reports them (4 on a 4+6-core Apple
 *   Silicon Mac), otherwise half the cores; at least 2 and at most cores - 1; fewer when other
 *   programs were already busy at the start (one core is always left for the app).
 * - 'max': cores - 1.  - A number: that many.
 * Never more than the run's peak users.
 */
const chooseWorkers = ({ cpuLimit, cores = cpuCount(), peakUsers = Infinity, maxWorkers = null, busyCores = 0 } = {}) => {
  const limit = normalizeCpuLimit(cpuLimit);
  const spare = Math.max(1, cores - 1);
  const byLimit = limit >= 100 ? spare : Math.max(1, Math.min(spare, Math.floor((cores * limit) / 100)));
  let count;
  let mode;
  if (maxWorkers === 'max') {
    mode = 'max';
    count = spare;
  } else if (Number.isInteger(maxWorkers) && maxWorkers >= 1) {
    mode = 'fixed';
    count = maxWorkers;
  } else {
    mode = 'auto';
    const fast = performanceCores();
    count = cores <= 2 ? 1 : Math.max(2, Math.min(fast || Math.floor(cores / 2), spare));
    const freeForWorkers = Math.max(1, Math.floor(cores - busyCores) - 1);
    count = Math.min(count, freeForWorkers);
  }
  count = Math.max(1, Math.min(count, byLimit, peakUsers, maxWorkersFromEnv()));
  return { count, mode, cores, performanceCores: performanceCores(), busyAtStartPercent: Math.round((busyCores / cores) * 100) };
};

const workersForCpuLimit = (options = {}) => chooseWorkers(options).count;

// Below-normal priority: when the user (or the server under test) needs the CPU,
// the OS serves them first, so the machine stays responsive. Threads started
// after this call inherit it.
const lowerProcessPriority = () => {
  try {
    os.setPriority(0, os.constants.priority.PRIORITY_BELOW_NORMAL);
    return true;
  } catch {
    return false;
  }
};

module.exports = { CPU_LIMITS, DEFAULT_CPU_LIMIT, cpuCount, normalizeCpuLimit, chooseWorkers, workersForCpuLimit, measureBusyCores, performanceCores, lowerProcessPriority };
