import { joinItemsJson } from './items-json';
import { validateItems, validateItemsJson } from './validate-items';

const request = (uid, name) => ({
  uid,
  type: 'http-request',
  name,
  seq: 1,
  request: { url: 'https://example.com', method: 'GET', headers: [], params: [], body: { mode: 'none' } }
});

const encode = (value) => new TextEncoder().encode(JSON.stringify(value));
const decode = (bytes) => JSON.parse(new TextDecoder().decode(bytes));

describe('validateItems', () => {
  it('returns the validated items as JSON and lets go of them', () => {
    const items = [request('r1aaaaaaaaaaaaaaaaaaa', 'One'), request('r2aaaaaaaaaaaaaaaaaaa', 'Two')];

    const { json } = validateItems(items);

    expect(json.map((item) => JSON.parse(item).name)).toEqual(['One', 'Two']);
    expect(items).toEqual([null, null]);
  });

  it('reports the first invalid item by its index in the collection', () => {
    const result = validateItems([request('r1aaaaaaaaaaaaaaaaaaa', 'One'), { uid: 'bad' }], 5);

    expect(result).toEqual({ error: expect.any(String), index: 6 });
  });
});

describe('validateItemsJson', () => {
  it('validates UTF-8 JSON and returns the items comma-separated in UTF-8', () => {
    const items = [request('r1aaaaaaaaaaaaaaaaaaa', 'Café — menu'), request('r2aaaaaaaaaaaaaaaaaaa', 'Two')];

    const { json } = validateItemsJson(encode(items), 0);

    expect(decode(joinItemsJson([json])).map((item) => item.name)).toEqual(['Café — menu', 'Two']);
  });

  it('reports an invalid item by its index in the collection', () => {
    expect(validateItemsJson(encode([{ uid: 'bad' }]), 3).index).toBe(3);
  });
});
