const { treePayload } = require('./tree-payload');

describe('treePayload', () => {
  it('writes one line per item, a folder before its own items, each with its depth', () => {
    const request = (uid) => ({ uid, type: 'http-request' });
    const tree = {
      root: { docs: 'one\ntwo' },
      items: [
        { uid: 'f1', items: [{ uid: 'f2', items: [request('r1')] }, request('r2')], root: {} },
        { uid: 'empty', items: [] },
        request('r3')
      ]
    };

    expect(treePayload('c1', tree).split('\n')).toEqual([
      '{"collectionUid":"c1","tree":{"root":{"docs":"one\\ntwo"}}}',
      '0{"uid":"f1","items":[],"root":{}}',
      '1{"uid":"f2","items":[]}',
      '2{"uid":"r1","type":"http-request"}',
      '1{"uid":"r2","type":"http-request"}',
      '0{"uid":"empty","items":[]}',
      '0{"uid":"r3","type":"http-request"}'
    ]);
  });

  it('writes a tree without items', () => {
    expect(treePayload('c1', { environments: [] })).toBe('{"collectionUid":"c1","tree":{"environments":[]}}');
  });
});
