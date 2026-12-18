import { joinItemsJson, splitIntoBatches } from './items-json';

const decode = (bytes) => JSON.parse(new TextDecoder().decode(bytes));

describe('splitIntoBatches', () => {
  it('splits neighbouring items into batches of similar size', () => {
    expect(splitIntoBatches([1, 1, 1, 1, 1, 1], 3)).toEqual([
      { start: 0, end: 2 },
      { start: 2, end: 4 },
      { start: 4, end: 6 }
    ]);
  });

  it('gives a large item a batch of its own and never returns an empty batch', () => {
    expect(splitIntoBatches([10, 1, 1, 1], 2)).toEqual([
      { start: 0, end: 1 },
      { start: 1, end: 4 }
    ]);
    expect(splitIntoBatches([1], 4)).toEqual([{ start: 0, end: 1 }]);
  });
});

describe('joinItemsJson', () => {
  it('joins comma-separated runs into one JSON array', () => {
    const runs = [new TextEncoder().encode('1,2'), new TextEncoder().encode('3')];

    expect(decode(joinItemsJson(runs))).toEqual([1, 2, 3]);
  });
});
