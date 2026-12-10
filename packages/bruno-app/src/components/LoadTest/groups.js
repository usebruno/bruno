/**
 * User groups in the Load Test form. A config without `groups` is one group,
 * "All users", built from the older top-level fields, so existing settings keep
 * working. Editing anything in the run order turns it into a groups list.
 */

export const DEFAULT_GROUP_ID = 'all';

export const configGroups = (config) => (config.groups?.length
  ? config.groups
  : [{
      id: DEFAULT_GROUP_ID,
      name: 'All users',
      share: 100,
      order: config.order || [],
      excludedItemUids: config.excludedItemUids || [],
      setupItemUids: config.setupItemUids || [],
      teardownItemUids: config.teardownItemUids || [],
      setupScope: config.setupScope || 'test'
    }]);

// Whole-number shares that add up to 100, e.g. 3 groups → 34, 33, 33.
export const evenShares = (count) => {
  const base = Math.floor(100 / count);
  return Array.from({ length: count }, (_, index) => base + (index < 100 - base * count ? 1 : 0));
};

export const withEvenShares = (groups) => {
  const shares = evenShares(groups.length);
  return groups.map((group, index) => ({ ...group, share: shares[index] }));
};

let counter = 0;
export const newGroupId = () => `g-${Date.now().toString(36)}-${(counter += 1)}`;

// A new group starts with nothing selected, so its flow is picked on purpose.
export const newGroup = (name, allUids) => ({
  id: newGroupId(),
  name,
  share: 0,
  order: [],
  excludedItemUids: [...allUids],
  setupItemUids: [],
  teardownItemUids: [],
  setupScope: 'test'
});

export const totalShare = (groups) => groups.reduce((sum, group) => sum + (Number(group.share) || 0), 0);
