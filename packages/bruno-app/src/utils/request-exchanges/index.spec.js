import { subscribeToStore, REQUEST_EXCHANGES_CHANGED } from './index';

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

  const notifyChanged = () => listeners.get(REQUEST_EXCHANGES_CHANGED)?.();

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
    expect(listeners.has(REQUEST_EXCHANGES_CHANGED)).toBe(false);
  });
});
