/**
 * User groups: different virtual users run different flows in the same test,
 * e.g. 70% "Browsers" (login → browse → add to cart) and 30% "Buyers"
 * (login → cart → checkout → pay). Each group has its own requests, order and
 * setup/teardown; the load profile and iteration data are shared.
 *
 * A spec without `groups` is one group with everything, so older specs work.
 */
const { requestLabels } = require('./metrics');

// The groups a spec describes, as plain data (safe to send to workers).
const rawGroupsOf = (spec) => (spec.groups?.length
  ? spec.groups
  : [{
      id: 'default',
      name: 'All users',
      share: 100,
      items: spec.items || [],
      setupItems: spec.setupItems || [],
      teardownItems: spec.teardownItems || [],
      setupScope: spec.setupScope
    }]);

// Groups with defaults filled in and metric labels for their requests. With
// more than one group, labels carry the group name ("Buyers · Checkout") so
// the same request in two groups stays two rows.
const normalizeGroups = (spec) => {
  const raw = rawGroupsOf(spec);
  const multiple = raw.length > 1;
  return raw.map((group, index) => {
    const labels = requestLabels(group.items || []);
    const labelByUid = new Map(labels.map((entry) => [entry.uid, multiple ? `${group.name} · ${entry.label}` : entry.label]));
    return {
      ...group,
      index,
      items: group.items || [],
      setupItems: group.setupItems || [],
      teardownItems: group.teardownItems || [],
      setupScope: group.setupScope === 'user' ? 'user' : 'test',
      labelOf: (item) => labelByUid.get(item.uid) || item.name,
      requests: labels.map((entry) => ({ ...entry, label: labelByUid.get(entry.uid), group: multiple ? group.name : null, groupId: group.id }))
    };
  });
};

const gcd = (a, b) => (b ? gcd(b, a % b) : a);

// A repeating order of group indexes that matches the shares as closely as
// possible at every point (smooth weighted round-robin), e.g. 70/30 →
// [0, 0, 1, 0, 0, 1, 0, 1, 0, 0]. Every worker computes the same cycle, so
// virtual user N belongs to the same group everywhere, and while users ramp up
// each group grows in proportion.
const assignmentCycle = (groups) => {
  let weights = groups.map((group) => Math.max(0, Math.round(Number(group.share) || 0)));
  if (weights.every((weight) => weight === 0)) weights = weights.map(() => 1);
  const divisor = weights.reduce((acc, weight) => (weight ? gcd(acc, weight) : acc), 0) || 1;
  weights = weights.map((weight) => weight / divisor);
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  const current = weights.map(() => 0);
  const cycle = [];
  for (let step = 0; step < total; step += 1) {
    weights.forEach((weight, index) => {
      current[index] += weight;
    });
    let pick = 0;
    current.forEach((value, index) => {
      if (value > current[pick]) pick = index;
    });
    current[pick] -= total;
    cycle.push(pick);
  }
  return cycle;
};

// Group index for virtual user number N (1-based).
const groupForUser = (cycle, virtualUserNumber) => cycle[(virtualUserNumber - 1) % cycle.length];

// Average requests per run, weighted by share (for throughput checks and estimates).
const requestsPerRun = (groups) => {
  const totalShare = groups.reduce((sum, group) => sum + (Number(group.share) || 0), 0) || groups.length;
  return groups.reduce((sum, group) => sum + (group.items.length * ((Number(group.share) || (totalShare / groups.length)) / totalShare)), 0);
};

module.exports = { rawGroupsOf, normalizeGroups, assignmentCycle, groupForUser, requestsPerRun };
