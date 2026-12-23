import { loadTreePayload, afterTreeLoads, whenTreeLoaded, dropTreeLoads, trackCollection } from './index';

// as bruno-electron's tree-payload.js writes it
const linesOf = (items, depth = 0) => items.flatMap((item) => (
  item.items ? [`${depth}${JSON.stringify({ ...item, items: [] })}`, ...linesOf(item.items, depth + 1)] : [`${depth}${JSON.stringify(item)}`]
));
const payloadOf = (collectionUid, { items = [], ...tree }) => {
  return [JSON.stringify({ collectionUid, tree }), ...linesOf(items)].join('\n');
};

const folder = (uid, items) => ({ uid, type: 'folder', name: uid, items });
const request = (uid, note = '') => ({ uid, type: 'http-request', name: uid, request: { url: `https://example.com/${uid}`, note } });

describe('loadTreePayload', () => {
  it('loads a small tree synchronously', () => {
    const tree = { root: { docs: 'line one\nline two' }, environments: [], items: [folder('f1', [request('r1')]), request('r2')] };
    const onLoaded = jest.fn();

    loadTreePayload(payloadOf('c1', tree), onLoaded);

    expect(onLoaded).toHaveBeenCalledWith({ collectionUid: 'c1', tree });
  });

  it('loads a tree without items', () => {
    const onLoaded = jest.fn();
    loadTreePayload(payloadOf('c1', { environments: [] }), onLoaded);
    expect(onLoaded).toHaveBeenCalledWith({ collectionUid: 'c1', tree: { environments: [], items: [] } });
  });

  it('loads a large tree in slices, frozen, before the events that follow it', async () => {
    const items = Array.from({ length: 300 }, (_, i) => folder(`f${i}`, [request(`r${i}`, 'x'.repeat(1000))]));
    const tree = { environments: [{ uid: 'e1', variables: [] }], items };
    const calls = [];

    loadTreePayload(payloadOf('c2', tree), ({ tree: loaded }) => calls.push(['tree', loaded]));
    afterTreeLoads('c2', () => calls.push(['loading']));
    expect(calls).toEqual([]);

    await whenTreeLoaded('c2');
    expect(calls.map(([name]) => name)).toEqual(['tree']);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(calls.map(([name]) => name)).toEqual(['tree', 'loading']);
    const loaded = calls[0][1];
    expect(loaded).toEqual(tree);
    expect(Object.isFrozen(loaded.items[0].items[0].request)).toBe(true);
    expect(Object.isFrozen(loaded.environments)).toBe(true);
  });

  it('puts nested items back where they were', () => {
    const tree = {
      items: [
        folder('f1', [folder('f2', [folder('f3', [request('r1')]), request('r2')]), folder('empty', []), request('r3')]),
        request('r4'),
        folder('f4', [request('r5')])
      ]
    };
    const onLoaded = jest.fn();

    loadTreePayload(payloadOf('nested', tree), onLoaded);

    expect(onLoaded).toHaveBeenCalledWith({ collectionUid: 'nested', tree });
  });

  it('yields while it parses one large folder', async () => {
    const tree = { items: [folder('f1', Array.from({ length: 300 }, (_, i) => request(`r${i}`, 'x'.repeat(1000))))] };
    // every look at the clock is 5 ms later
    let now = 0;
    const clock = jest.spyOn(performance, 'now').mockImplementation(() => (now += 5));
    const timers = jest.spyOn(global, 'setTimeout');
    let loaded;

    loadTreePayload(payloadOf('wide', tree), (result) => (loaded = result.tree));
    await whenTreeLoaded('wide');

    expect(timers.mock.calls.length).toBeGreaterThan(50);
    expect(loaded).toEqual(tree);
    expect(Object.isFrozen(loaded.items[0].items)).toBe(true);
    clock.mockRestore();
    timers.mockRestore();
  });

  it('drops the queued work of a removed collection, and loads its successor', async () => {
    const large = (name) => ({ items: Array.from({ length: 300 }, (_, i) => request(`${name}${i}`, 'x'.repeat(1000))) });
    const onOldLoaded = jest.fn();
    const oldEvent = jest.fn();
    const onNewLoaded = jest.fn();
    const isCurrent = trackCollection('reopened');
    loadTreePayload(payloadOf('reopened', large('old')), onOldLoaded);
    afterTreeLoads('reopened', oldEvent);
    const oldLoad = whenTreeLoaded('reopened');

    dropTreeLoads('reopened');
    loadTreePayload(payloadOf('reopened', large('new')), onNewLoaded);
    await Promise.all([oldLoad, whenTreeLoaded('reopened')]);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(isCurrent()).toBe(false);
    expect(trackCollection('reopened')()).toBe(true);
    expect(onOldLoaded).not.toHaveBeenCalled();
    expect(oldEvent).not.toHaveBeenCalled();
    expect(onNewLoaded.mock.calls[0][0].tree.items[0].uid).toBe('new0');
  });

  it('fails whenTreeLoaded when a large tree cannot be loaded, and still runs the events after it', async () => {
    const items = Array.from({ length: 300 }, (_, i) => request(`r${i}`, 'x'.repeat(1000)));
    const payload = `${payloadOf('c4', { items })}\n{not json`;
    const after = jest.fn();
    jest.spyOn(console, 'error').mockImplementation(() => {});

    loadTreePayload(payload, jest.fn());
    afterTreeLoads('c4', after);

    await expect(whenTreeLoaded('c4')).rejects.toThrow();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(after).toHaveBeenCalled();
  });

  it('forgets a failed load once a later tree loads', async () => {
    const items = Array.from({ length: 300 }, (_, i) => request(`r${i}`, 'x'.repeat(1000)));
    jest.spyOn(console, 'error').mockImplementation(() => {});
    loadTreePayload(`${payloadOf('c5', { items })}\n{not json`, jest.fn());
    await expect(whenTreeLoaded('c5')).rejects.toThrow();

    loadTreePayload(payloadOf('c5', { items: [request('r1')] }), jest.fn());

    await expect(whenTreeLoaded('c5')).resolves.toBeUndefined();
  });

  it('runs events at once when no tree is loading', () => {
    const task = jest.fn();
    afterTreeLoads('c3', task);
    expect(task).toHaveBeenCalled();
  });
});
