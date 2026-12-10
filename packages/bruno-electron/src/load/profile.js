/**
 * Load profiles and how they are split across workers.
 *
 * Every split is computed from the global value with the same deterministic
 * rule, so the per-worker shares always add up exactly to the global target
 * (the remainder goes to the lowest worker indexes).
 */
// No cap on virtual users: the capacity estimate and the CPU/memory warnings say what this
// machine can do. "Requests per second" runs add senders as needed, up to this default.
const DEFAULT_MAX_SENDERS = 10000;
const MAX_ITERATIONS = 1000000;
const DEFAULT_MAX_DURATION_SEC = 30 * 60;
const MAX_REQUEST_RATE = 100000;

// Profiles that end when their iterations are done, not after a set time.
const FINITE_PROFILE_TYPES = new Set(['burst', 'per-user-iterations', 'shared-iterations']);
const isFiniteProfile = (profile) => FINITE_PROFILE_TYPES.has(profile.type);

// Total iterations a finite profile will run, or null for time-based profiles.
const plannedIterations = (profile) => {
  switch (profile.type) {
    case 'burst':
      return profile.vus;
    case 'per-user-iterations':
      return profile.vus * profile.iterations;
    case 'shared-iterations':
      return profile.iterations;
    default:
      return null;
  }
};

const splitEvenly = (total, parts) => {
  const base = Math.floor(total / parts);
  const remainder = total - base * parts;
  return Array.from({ length: parts }, (_, index) => base + (index < remainder ? 1 : 0));
};

const rampStagesTarget = (stages, elapsedSec) => {
  let stageStart = 0;
  let from = 0;
  for (const stage of stages) {
    const end = stageStart + stage.durationSec;
    if (elapsedSec < end) {
      const progress = stage.durationSec > 0 ? (elapsedSec - stageStart) / stage.durationSec : 1;
      return Math.round(from + (stage.target - from) * progress);
    }
    stageStart = end;
    from = stage.target;
  }
  return 0;
};

// Requests per second at `elapsedSec` for an arrival-rate profile: stages are
// interpolated like ramp stages, without rounding. A plain `rate` is constant.
const requestRateAt = (profile, elapsedSec) => {
  if (!Array.isArray(profile.stages)) return profile.rate || 0;
  let stageStart = 0;
  let from = 0;
  for (const stage of profile.stages) {
    const end = stageStart + stage.durationSec;
    if (elapsedSec < end) {
      const progress = stage.durationSec > 0 ? (elapsedSec - stageStart) / stage.durationSec : 1;
      return from + (stage.target - from) * progress;
    }
    stageStart = end;
    from = stage.target;
  }
  return 0;
};

const peakRequestRate = (profile) => (Array.isArray(profile.stages)
  ? Math.max(0, ...profile.stages.map((stage) => stage.target))
  : profile.rate || 0);

const totalDurationSec = (profile) => {
  switch (profile.type) {
    case 'fixed':
      return profile.durationSec;
    case 'arrival-rate':
      return Array.isArray(profile.stages) ? profile.stages.reduce((sum, stage) => sum + stage.durationSec, 0) : profile.durationSec;
    case 'ramp':
      return profile.stages.reduce((sum, stage) => sum + stage.durationSec, 0);
    case 'burst':
    case 'per-user-iterations':
    case 'shared-iterations':
      return profile.maxDurationSec || DEFAULT_MAX_DURATION_SEC;
    default:
      throw new Error(`Unknown load profile: ${profile.type}`);
  }
};

const peakVirtualUsers = (profile) => {
  switch (profile.type) {
    case 'fixed':
    case 'burst':
    case 'per-user-iterations':
    case 'shared-iterations':
      return profile.vus;
    case 'ramp':
      return Math.max(0, ...profile.stages.map((stage) => stage.target));
    case 'arrival-rate':
      return profile.maxVUs || DEFAULT_MAX_SENDERS;
    default:
      return 0;
  }
};

// Global number of virtual users that should be active at `elapsedSec` (closed models).
const targetVirtualUsers = (profile, elapsedSec) => {
  if (elapsedSec >= totalDurationSec(profile)) return 0;
  switch (profile.type) {
    case 'fixed':
    case 'burst':
    case 'per-user-iterations':
    case 'shared-iterations':
      return profile.vus;
    case 'ramp':
      return rampStagesTarget(profile.stages, elapsedSec);
    default:
      return 0;
  }
};

const validateProfile = (profile) => {
  const peak = peakVirtualUsers(profile);
  if (!Number.isInteger(peak) || peak < 1) {
    throw new Error('The load profile needs at least one virtual user.');
  }
  if (profile.type === 'per-user-iterations' || profile.type === 'shared-iterations') {
    if (!Number.isInteger(profile.iterations) || profile.iterations < 1) {
      throw new Error('Iterations must be a whole number of at least 1.');
    }
    if (plannedIterations(profile) > MAX_ITERATIONS) {
      throw new Error(`A run can have at most ${MAX_ITERATIONS.toLocaleString('en-US')} iterations.`);
    }
  }
  if (profile.type === 'arrival-rate' && !(peakRequestRate(profile) > 0)) {
    throw new Error('Requests per second must be greater than zero.');
  }
  if (profile.type === 'arrival-rate' && peakRequestRate(profile) > MAX_REQUEST_RATE) {
    throw new Error(`The beta supports up to ${MAX_REQUEST_RATE.toLocaleString('en-US')} requests per second.`);
  }
  const duration = totalDurationSec(profile);
  if (!(duration > 0)) {
    throw new Error('The load profile needs a duration.');
  }
};

module.exports = {
  DEFAULT_MAX_SENDERS,
  isFiniteProfile,
  plannedIterations,
  splitEvenly,
  totalDurationSec,
  peakVirtualUsers,
  targetVirtualUsers,
  requestRateAt,
  peakRequestRate,
  validateProfile
};
