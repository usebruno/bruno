import { putOpenCollectionsLast } from './collection-order';

const alpha = { path: '/work/alpha', name: 'Alpha' };
const beta = { path: '/work/beta', name: 'Beta' };
const gamma = { path: '/work/gamma', name: 'Gamma' };

describe('putOpenCollectionsLast', () => {
  it('moves the open collections after the others, keeping the order within each group', () => {
    expect(putOpenCollectionsLast([alpha, beta, gamma], new Set(['/work/alpha', '/work/beta']))).toEqual([gamma, alpha, beta]);
  });

  it.each([
    ['nothing is open', new Set()],
    ['none of them is open', new Set(['/work/elsewhere'])]
  ])('returns the same list when %s', (_description, openPathKeys) => {
    const collections = [alpha, beta];

    expect(putOpenCollectionsLast(collections, openPathKeys)).toBe(collections);
  });
});
