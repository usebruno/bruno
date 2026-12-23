import { removeCollection, sortCollections } from 'providers/ReduxStore/slices/collections';
import { trackCollection } from 'providers/App/treeLoadQueue';
import { treeLoadsMiddleware } from './middleware';

describe('treeLoadsMiddleware', () => {
  it('drops the tree loads of a removed collection only', () => {
    const next = jest.fn((action) => action);
    const run = treeLoadsMiddleware()(next);
    const removed = trackCollection('c1');
    const kept = trackCollection('c2');

    run(sortCollections({ order: 'default' }));
    expect(removed()).toBe(true);

    const action = removeCollection({ collectionUid: 'c1' });
    expect(run(action)).toBe(action);
    expect(removed()).toBe(false);
    expect(kept()).toBe(true);
    expect(next).toHaveBeenCalledTimes(2);
  });
});
