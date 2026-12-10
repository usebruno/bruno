import { computeCapacity, estimateKeyFor, estimatedRequestsForCalibration } from './capacity';

const result = {
  iterationMs: 250,
  cpuMsPerIteration: 200,
  capacityIterationsPerSecond: 160,
  memoryLimitUsers: 900,
  connectionLimitUsers: 2000,
  memoryPerUserMb: 6,
  openFileLimit: 2256
};

describe('capacity estimate', () => {
  it('limits users by CPU for the current think time, and recommends 75%', () => {
    const capacity = computeCapacity(result, { thinkTimeMs: 1000 });
    // 160 iterations/s × 1.25 s per user cycle = 200 users.
    expect(capacity.limits.cpu).toBe(200);
    expect(capacity.estimatedMax).toBe(200);
    expect(capacity.recommendedMax).toBe(150);
    expect(capacity.limitingFactor).toBe('cpu');
  });

  it('recalculates when think time changes, without measuring again', () => {
    expect(computeCapacity(result, { thinkTimeMs: 0 }).limits.cpu).toBe(40);
  });

  it('reports memory or connections when they are the lower limit', () => {
    expect(computeCapacity({ ...result, memoryLimitUsers: 120 }, { thinkTimeMs: 1000 })).toMatchObject({ estimatedMax: 120, recommendedMax: 90, limitingFactor: 'memory' });
    expect(computeCapacity({ ...result, connectionLimitUsers: 100 }, { thinkTimeMs: 1000 })).toMatchObject({ estimatedMax: 100, limitingFactor: 'connections' });
  });

  it('recommends 75% of the machine limit, with no fixed cap', () => {
    const capacity = computeCapacity({ ...result, capacityIterationsPerSecond: 100000, memoryLimitUsers: 50000, connectionLimitUsers: null }, { thinkTimeMs: 1000 });
    expect(capacity).toMatchObject({ estimatedMax: 50000, recommendedMax: 37500, limitingFactor: 'memory' });
  });

  it('marks an estimate out of date when the work per iteration changes', () => {
    const base = { mode: 'scenario', itemUids: ['b', 'a'], setupItemUids: ['s'], setupScope: 'test', sandboxMode: 'safe' };
    // Order and once-per-test setup don't change what one iteration costs.
    expect(estimateKeyFor(base)).toBe(estimateKeyFor({ ...base, itemUids: ['a', 'b'], setupItemUids: [] }));
    expect(estimateKeyFor(base)).not.toBe(estimateKeyFor({ ...base, sandboxMode: 'developer' }));
    expect(estimateKeyFor(base)).not.toBe(estimateKeyFor({ ...base, itemUids: ['a'] }));
    expect(estimateKeyFor(base)).not.toBe(estimateKeyFor({ ...base, setupScope: 'user' }));
  });

  it('counts the users calibration runs', () => {
    // 8 users per worker; Auto is about half the cores (5 of 10), Maximum every core but one.
    expect(estimatedRequestsForCalibration({ cores: 10 })).toBe(5 * 8);
    expect(estimatedRequestsForCalibration({ cores: 10, maxWorkers: 'max' })).toBe(9 * 8);
  });
});
