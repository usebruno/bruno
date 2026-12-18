const { describe, it, expect } = require('@jest/globals');
const { createCollectionTreeIndex, getTreePathFromCollectionToItem, findItemInCollection } = require('../../../src/utils/collection');

const request = (pathname) => ({ pathname, type: 'http-request' });
const folder = (pathname, items = []) => ({ pathname, type: 'folder', items });

describe('CLI collection tree index', () => {
  it('preserves root-to-leaf ancestry, sibling isolation and original references', () => {
    const first = request('/c/a/deep/one.bru');
    const second = request('/c/b/two.bru');
    const root = request('/c/root.bru');
    const deep = folder('/c/a/deep', [first]);
    const a = folder('/c/a', [deep]);
    const b = folder('/c/b', [second]);
    const collection = { items: [a, b, root] };
    const index = createCollectionTreeIndex(collection);

    for (const [item, expected] of [[first, [a, deep, first]], [second, [b, second]], [root, [root]], [deep, [a, deep]]]) {
      const result = getTreePathFromCollectionToItem(collection, { ...item }, index);
      expect(result).toEqual(getTreePathFromCollectionToItem(collection, item));
      expect(result).toHaveLength(expected.length);
      result.forEach((entry, position) => expect(entry).toBe(expected[position]));
      expect(findItemInCollection(collection, item.pathname, index)).toBe(item);
    }
  });

  it('handles missing items and empty collections without a fallback tree scan', () => {
    const collection = { items: [] };
    const index = createCollectionTreeIndex(collection);
    expect(index.size).toBe(0);
    expect(getTreePathFromCollectionToItem(collection, { pathname: '/missing' }, index)).toEqual([]);
    expect(findItemInCollection(collection, '/missing', index)).toBeUndefined();
  });

  it('retains live item references and returns independent path arrays', () => {
    const child = request('/c/a/child.bru');
    const parent = folder('/c/a', [child]);
    const collection = { items: [parent] };
    const index = createCollectionTreeIndex(collection);
    const result = getTreePathFromCollectionToItem(collection, child, index);
    result.pop();
    parent.root = { request: { vars: { req: [{ name: 'region', value: 'eu' }] } } };

    const next = getTreePathFromCollectionToItem(collection, child, index);
    expect(next).toEqual([parent, child]);
    expect(next[0].root).toBe(parent.root);
  });

  it('indexes children attached to non-folder items consistently with existing traversal', () => {
    const child = request('/c/example.bru');
    const parent = { ...request('/c/request.bru'), items: [child] };
    const collection = { items: [parent] };
    const index = createCollectionTreeIndex(collection);
    expect(getTreePathFromCollectionToItem(collection, child, index)).toEqual(
      getTreePathFromCollectionToItem(collection, child)
    );
  });

  it('does not revisit collection children for repeated indexed lookups', () => {
    const count = 1000;
    let childReads = 0;
    const items = Array.from({ length: count }, (_, i) => ({
      ...request(`/c/request-${i}.bru`),
      get items() {
        childReads++;
        return undefined;
      }
    }));
    const collection = { items };
    const index = createCollectionTreeIndex(collection);
    expect(childReads).toBe(count);

    for (const item of items) {
      expect(getTreePathFromCollectionToItem(collection, item, index)[0]).toBe(item);
      expect(findItemInCollection(collection, item.pathname, index)).toBe(item);
    }

    expect(childReads).toBe(count);
  });
});
