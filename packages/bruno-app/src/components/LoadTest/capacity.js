import { normalizeCpuLimit, workersForCpuLimit } from './cpuLimit';

/**
 * Turns a capacity estimate (raw measurements from this machine) into a user
 * limit for the current settings. Think time is applied here, so changing it
 * updates the numbers without measuring again.
 */

// Share of the estimated limit recommended, leaving room for measurement noise,
// core scheduling, garbage collection and the app itself.
export const SAFETY_SHARE = 0.75;

// Calibration runs 4 users per worker for 1 warm-up, 1 concurrent warm-up and 3 measured iterations.
// Calibration runs 8 users per worker for about 5 seconds.
const CALIBRATION_USERS_PER_WORKER = 8;

// Settings that change what one iteration costs; an estimate made with
// different values is out of date.
export const estimateKeyFor = ({ mode, itemUids, setupItemUids, setupScope, sandboxMode, cpuLimit }) => JSON.stringify({
  mode,
  cpuLimit: normalizeCpuLimit(cpuLimit),
  items: [...(itemUids || [])].sort(),
  setup: setupScope === 'user' ? [...(setupItemUids || [])].sort() : [],
  sandboxMode: sandboxMode || 'safe'
});

// Users the calibration runs (the prop name is kept for the panel).
export const estimatedRequestsForCalibration = ({ cores, cpuLimit, maxWorkers }) => workersForCpuLimit({ cpuLimit, cores, maxWorkers }) * CALIBRATION_USERS_PER_WORKER;

const LIMIT_LABELS = {
  cpu: 'CPU',
  memory: 'memory',
  connections: 'open connections'
};

export const computeCapacity = (result, { thinkTimeMs = 0 } = {}) => {
  if (!result) return null;
  // Time one user takes per iteration: the iteration itself, then its think time.
  const cycleMs = (result.iterationMs || 0) + Math.max(0, Number(thinkTimeMs) || 0);
  const limits = {
    cpu: Math.max(1, Math.floor((result.capacityIterationsPerSecond * cycleMs) / 1000)),
    memory: Math.max(1, result.memoryLimitUsers),
    connections: result.connectionLimitUsers ? Math.max(1, result.connectionLimitUsers) : Infinity
  };
  const limitingFactor = Object.keys(limits).reduce((lowest, key) => (limits[key] < limits[lowest] ? key : lowest), 'cpu');
  const estimatedMax = limits[limitingFactor];
  const machineMax = Math.min(limits.cpu, limits.memory, limits.connections);

  return {
    estimatedMax,
    recommendedMax: Math.max(1, Math.floor(machineMax * SAFETY_SHARE)),
    limitingFactor,
    limitingLabel: LIMIT_LABELS[limitingFactor],
    limits,
    maxIterationsPerSecond: result.capacityIterationsPerSecond,
    // Requests per second the recommended users would send at this think time.
    recommendedRps: cycleMs > 0
      ? (Math.max(1, Math.floor(machineMax * SAFETY_SHARE)) * (result.requestsPerIteration || 1) * 1000) / cycleMs
      : null,
    maxRequestsPerSecond: result.capacityIterationsPerSecond * (result.requestsPerIteration || 1)
  };
};
