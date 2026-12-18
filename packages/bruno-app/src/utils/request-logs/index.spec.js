import { subscribeToStore, listRunnerEntries, withStoredResults, REQUEST_LOGS_CHANGED } from './index';

const deferred = () => {
  let resolve;
  const promise = new Promise((r) => (resolve = r));
  return { promise, resolve };
};

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('subscribeToStore', () => {
  let listeners;

  beforeEach(() => {
    listeners = new Map();
    window.ipcRenderer = {
      on: jest.fn((channel, handler) => {
        listeners.set(channel, handler);
        return () => listeners.delete(channel);
      })
    };
  });

  const notifyChanged = () => listeners.get(REQUEST_LOGS_CHANGED)?.();

  it('reads again when a stored exchange changes, while live', async () => {
    const read = jest.fn().mockResolvedValueOnce('request leg').mockResolvedValueOnce('response leg');
    const onResult = jest.fn();

    subscribeToStore(read, onResult, { live: true });
    await flush();
    notifyChanged();
    await flush();

    expect(onResult.mock.calls).toEqual([['request leg'], ['response leg']]);
  });

  it('reads once and does not listen when not live', async () => {
    const read = jest.fn().mockResolvedValue('row');

    subscribeToStore(read, jest.fn(), { live: false });
    await flush();

    expect(read).toHaveBeenCalledTimes(1);
    expect(window.ipcRenderer.on).not.toHaveBeenCalled();
  });

  it('folds changes during a read into one more read', async () => {
    const first = deferred();
    const read = jest.fn().mockReturnValueOnce(first.promise).mockResolvedValue('latest');
    const onResult = jest.fn();

    subscribeToStore(read, onResult, { live: true });
    notifyChanged();
    notifyChanged();
    first.resolve('stale');
    await flush();

    expect(read).toHaveBeenCalledTimes(2);
    expect(onResult).toHaveBeenLastCalledWith('latest');
  });

  it('stops listening and drops pending results once stopped', async () => {
    const pending = deferred();
    const onResult = jest.fn();

    const subscription = subscribeToStore(() => pending.promise, onResult, { live: true });
    subscription.stop();
    pending.resolve('late');
    await flush();

    expect(onResult).not.toHaveBeenCalled();
    expect(listeners.has(REQUEST_LOGS_CHANGED)).toBe(false);
  });
});

describe('listRunnerEntries', () => {
  afterEach(() => {
    delete window.ipcRenderer;
  });

  it('reads every page of the run', async () => {
    const run = { workspaceUid: 'ws-1', collectionUid: 'col-1', iterationIndex: 0 };
    const rows = Array.from({ length: 450 }, (_, i) => ({ requestUid: `run-${i}` }));
    const invoke = jest.fn((_channel, { offset, limit }) => Promise.resolve(rows.slice(offset, offset + limit)));
    window.ipcRenderer = { invoke };

    expect(await listRunnerEntries(run, 200)).toEqual(rows);
    expect(invoke.mock.calls.map(([, params]) => params)).toEqual([0, 200, 400].map((offset) => ({
      workspace_uid: 'ws-1', collection_uid: 'col-1', iteration_index: 0, offset, limit: 200
    })));
  });
});

describe('withStoredResults', () => {
  const item = { uid: 'item-1', testResults: [{ status: 'fail' }], assertionResults: [{ status: 'fail' }] };

  it('prefers the stored tests and assertions', () => {
    expect(withStoredResults(item, { tests: [{ status: 'pass' }], assertions: [] })).toMatchObject({
      testResults: [{ status: 'pass' }],
      assertionResults: []
    });
  });

  it('keeps the results the item carries when none were stored', () => {
    expect(withStoredResults(item, undefined)).toEqual(item);
    expect(withStoredResults(item, { tests: null, assertions: null })).toEqual(item);
  });
});
