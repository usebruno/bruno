import reducer, { collectionLoadedFromTree } from 'providers/ReduxStore/slices/collections';

const deepFreeze = (value) => {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
};

describe('transient items in a loaded tree', () => {
  it('marks items in the temp directory, also when the tree is frozen', () => {
    const tree = deepFreeze({
      items: [
        { uid: 'f1', type: 'folder', name: 'f', pathname: '/coll/f', items: [
          { uid: 'r1', type: 'http-request', name: 'kept', pathname: '/coll/f/kept.yml' },
          { uid: 'r2', type: 'http-request', name: 'scratch', pathname: '/tmp/bruno-1/scratch.yml' }
        ] },
        { uid: 'r3', type: 'http-request', name: 'other', pathname: '/coll/other.yml' }
      ]
    });
    const state = reducer(
      { collections: [{ uid: 'c1', pathname: '/coll', items: [], environments: [] }], tempDirectories: { c1: '/tmp/bruno-1' } },
      collectionLoadedFromTree({ collectionUid: 'c1', tree })
    );

    const [folder, other] = state.collections[0].items;
    expect(folder.items.map((item) => item.isTransient)).toEqual([undefined, true]);
    expect(folder.items[0]).toBe(tree.items[0].items[0]);
    expect(other).toBe(tree.items[1]);
  });
});
