// Mirrors packages/bruno-electron/src/load/cpu-limit.js: how much of this machine a run may use.
export const CPU_LIMIT_OPTIONS = [
  { value: 25, label: 'A quarter of this machine' },
  { value: 50, label: 'Half of this machine' },
  { value: 75, label: 'Three quarters of this machine' },
  { value: 100, label: 'All of this machine' }
];
export const DEFAULT_CPU_LIMIT = 100;

export const normalizeCpuLimit = (value) => (CPU_LIMIT_OPTIONS.some((option) => option.value === Number(value)) ? Number(value) : DEFAULT_CPU_LIMIT);

export const workersForCpuLimit = ({ cpuLimit, cores, maxWorkers = null }) => {
  const limit = normalizeCpuLimit(cpuLimit);
  const spare = Math.max(1, cores - 1);
  const byLimit = limit >= 100 ? spare : Math.max(1, Math.min(spare, Math.floor((cores * limit) / 100)));
  // Auto here is an approximation (the app can't see performance cores or other programs' load);
  // the run reports the number it actually used.
  let count;
  if (maxWorkers === 'max') count = spare;
  else if (Number.isInteger(Number(maxWorkers)) && Number(maxWorkers) >= 1) count = Number(maxWorkers);
  else count = cores <= 2 ? 1 : Math.max(2, Math.min(Math.floor(cores / 2), spare));
  return Math.max(1, Math.min(byLimit, count));
};

// CPU % (of the whole machine) at which the run is at its limit.
export const cpuWarningPercent = (cpuLimit) => {
  const limit = normalizeCpuLimit(cpuLimit);
  return limit >= 100 ? 70 : limit * 0.9;
};
