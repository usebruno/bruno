import { describe, it, expect } from '@jest/globals';
import { isPathIgnored, resolveCollectionVersion, sortByNameThenSequence } from './index';

describe('resolveCollectionVersion', () => {
  it('reads version for an OpenCollection (.yml) config', () => {
    expect(resolveCollectionVersion({ version: '2.3.0', collectionVersion: 'ignored' }, true)).toBe('2.3.0');
  });

  it('reads collectionVersion for a .bru config, not the schema marker in version', () => {
    expect(resolveCollectionVersion({ version: '1', collectionVersion: 'v2.3.0' }, false)).toBe('v2.3.0');
  });

  it('returns an empty string when the relevant field is missing', () => {
    expect(resolveCollectionVersion({ version: '1' }, false)).toBe('');
    expect(resolveCollectionVersion(null, true)).toBe('');
    expect(resolveCollectionVersion(undefined, false)).toBe('');
  });
});

describe('sortByNameThenSequence', () => {
  it('returns an empty array unchanged', () => {
    expect(sortByNameThenSequence([])).toEqual([]);
  });

  it('returns a new array and does not mutate the input', () => {
    const items = [
      { name: 'b', seq: 2 },
      { name: 'a', seq: 1 }
    ];
    const snapshot = JSON.parse(JSON.stringify(items));
    const result = sortByNameThenSequence(items);

    expect(result).not.toBe(items);
    expect(items).toEqual(snapshot);
  });

  it('sorts alphabetically by name when no sequence is set', () => {
    const result = sortByNameThenSequence([{ name: 'c' }, { name: 'a' }, { name: 'b' }]);
    expect(result.map((i) => i.name)).toEqual(['a', 'b', 'c']);
  });

  it('orders items by their 1-based seq', () => {
    const result = sortByNameThenSequence([
      { name: 'c', seq: 3 },
      { name: 'a', seq: 1 },
      { name: 'b', seq: 2 }
    ]);
    expect(result.map((i) => i.name)).toEqual(['a', 'b', 'c']);
  });

  it('groups a duplicate seq in alphabetical order', () => {
    const result = sortByNameThenSequence([
      { name: 'z', seq: 1 },
      { name: 'a', seq: 1 },
      { name: 'm', seq: 2 }
    ]);
    expect(result.map((i) => i.name)).toEqual(['a', 'z', 'm']);
  });

  it('treats a non-positive or non-integer seq as unsequenced, ordering those alphabetically after the sequenced ones', () => {
    const items = [
      { name: 'a', seq: 0 },
      { name: 'b', seq: -1 },
      { name: 'c', seq: 1.5 },
      { name: 'd', seq: NaN },
      { name: 'e', seq: Infinity },
      { name: 'f', seq: undefined },
      { name: 'x', seq: 1 }
    ];
    const result = sortByNameThenSequence(items);
    expect(result.map((i) => i.name)).toEqual(['x', 'a', 'b', 'c', 'd', 'e', 'f']);
  });

  it('inserts sequenced items at their positions among unsequenced ones', () => {
    const result = sortByNameThenSequence([
      { name: 'f' },
      { name: 'a', seq: 1 },
      { name: 'e' },
      { name: 'b', seq: 2 },
      { name: 'd' },
      { name: 'c', seq: 4 }
    ]);
    expect(result.map((i) => i.name)).toEqual(['a', 'b', 'd', 'c', 'e', 'f']);
  });

  it('handles seq values beyond the array length', () => {
    const result = sortByNameThenSequence([
      { name: 'a', seq: 10 },
      { name: 'b' },
      { name: 'c', seq: 20 }
    ]);
    expect(result.map((i) => i.name)).toEqual(['b', 'a', 'c']);
  });
});

describe('isPathIgnored', () => {
  it('matches an entry exactly and everything beneath it', () => {
    expect(isPathIgnored('drafts', ['drafts'])).toBe(true);
    expect(isPathIgnored('drafts/get-user.yml', ['drafts'])).toBe(true);
    expect(isPathIgnored('drafts/nested/get-user.yml', ['drafts'])).toBe(true);
  });

  it('does not match a sibling that only shares the entry as a name prefix', () => {
    expect(isPathIgnored('drafts-v2/get-user.yml', ['drafts'])).toBe(false);
    expect(isPathIgnored('drafts.yml', ['drafts'])).toBe(false);
  });

  it('matches nested entries relative to the collection root only', () => {
    expect(isPathIgnored('users/legacy/get-user.yml', ['users/legacy'])).toBe(true);
    expect(isPathIgnored('legacy/get-user.yml', ['users/legacy'])).toBe(false);
    expect(isPathIgnored('admin/users/legacy/get-user.yml', ['users/legacy'])).toBe(false);
  });

  it('matches a single ignored file', () => {
    expect(isPathIgnored('users/get-user.bru', ['users/get-user.bru'])).toBe(true);
    expect(isPathIgnored('users/list-users.bru', ['users/get-user.bru'])).toBe(false);
  });

  it('treats backslashes in an entry as separators', () => {
    expect(isPathIgnored('users/legacy/get-user.yml', ['users\\legacy'])).toBe(true);
  });

  it('treats backslashes in the path as part of the name', () => {
    expect(isPathIgnored('users\\legacy', ['users/legacy'])).toBe(false);
  });

  it('skips empty and non-string entries', () => {
    expect(isPathIgnored('users/get-user.yml', [''])).toBe(false);
    expect(isPathIgnored('users/get-user.yml', [null, 42] as unknown as string[])).toBe(false);
  });

  it('ignores nothing when there is no ignore list', () => {
    expect(isPathIgnored('users/get-user.yml', undefined)).toBe(false);
    expect(isPathIgnored('users/get-user.yml', null)).toBe(false);
    expect(isPathIgnored('users/get-user.yml', [])).toBe(false);
  });
});
