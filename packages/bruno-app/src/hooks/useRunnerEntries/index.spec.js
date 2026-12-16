import { act, renderHook, waitFor } from '@testing-library/react';
import useRunnerEntries from './index';

const RUN = { workspaceUid: 'ws-1', collectionUid: 'col-1', iterationIndex: 0, pageLength: 200 };

const deferred = () => {
  let resolve;
  const promise = new Promise((r) => (resolve = r));
  return { promise, resolve };
};

describe('useRunnerEntries', () => {
  let invoke;
  let notify;
  let stored;
  let error;

  const calls = (channel) => invoke.mock.calls.filter(([name]) => name === channel).map(([, params]) => params);

  beforeEach(() => {
    stored = { 'run-1': { requestUid: 'run-1', tests: [{ status: 'pass' }], assertions: null } };
    invoke = jest.fn((channel, params) => {
      if (channel === 'datastore:runner_entries:list_runner_entries') return Promise.resolve(Object.values(stored));
      if (channel === 'datastore:runner_entries:get_runner_entry') return Promise.resolve(stored[params.request_uid] ?? null);
      return Promise.resolve(undefined);
    });
    window.ipcRenderer = {
      invoke,
      on: jest.fn((_channel, handler) => {
        notify = handler;
        return () => (notify = null);
      })
    };
    error = jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    error.mockRestore();
    delete window.ipcRenderer;
  });

  it('lists the stored requests of the run, keyed by request uid', async () => {
    const { result } = renderHook(() => useRunnerEntries(RUN));

    await waitFor(() => expect(result.current.rows['run-1']).toBeDefined());
    expect(calls('datastore:runner_entries:list_runner_entries')).toEqual([
      { workspace_uid: 'ws-1', collection_uid: 'col-1', iteration_index: 0, offset: 0, limit: 200 }
    ]);
  });

  it('reads only the request a notification names, and adds or updates its row', async () => {
    const { result } = renderHook(() => useRunnerEntries(RUN));
    await waitFor(() => expect(result.current.rows['run-1']).toBeDefined());
    stored['run-2'] = { requestUid: 'run-2', tests: null, assertions: [{ status: 'fail' }] };

    act(() => notify({ requestUid: 'run-2' }));

    await waitFor(() => expect(result.current.rows['run-2']).toEqual(stored['run-2']));
    expect(calls('datastore:runner_entries:list_runner_entries')).toHaveLength(1);
    expect(calls('datastore:runner_entries:get_runner_entry')).toEqual([
      { workspace_uid: 'ws-1', collection_uid: 'col-1', iteration_index: 0, request_uid: 'run-2' }
    ]);
  });

  it('ignores a request that is not part of the run', async () => {
    const { result } = renderHook(() => useRunnerEntries(RUN));
    await waitFor(() => expect(result.current.rows['run-1']).toBeDefined());

    await act(async () => notify({ requestUid: 'single-1' }));

    expect(Object.keys(result.current.rows)).toEqual(['run-1']);
  });

  it('lists the run again after a clear', async () => {
    const { result } = renderHook(() => useRunnerEntries(RUN));
    await waitFor(() => expect(result.current.rows['run-1']).toBeDefined());
    delete stored['run-1'];

    act(() => notify());

    await waitFor(() => expect(result.current.rows).toEqual({}));
    expect(calls('datastore:runner_entries:list_runner_entries')).toHaveLength(2);
  });

  it('keeps a newer row when an older read of it finishes last', async () => {
    const slowRead = deferred();
    const { result } = renderHook(() => useRunnerEntries(RUN));
    await waitFor(() => expect(result.current.rows['run-1']).toBeDefined());
    invoke.mockImplementationOnce(() => slowRead.promise);
    act(() => notify({ requestUid: 'run-1' }));
    stored['run-1'] = { requestUid: 'run-1', tests: [{ status: 'fail' }], assertions: null };

    act(() => notify({ requestUid: 'run-1' }));
    await waitFor(() => expect(result.current.rows['run-1'].tests).toEqual([{ status: 'fail' }]));
    await act(async () => slowRead.resolve({ requestUid: 'run-1', tests: [], assertions: null }));

    expect(result.current.rows['run-1'].tests).toEqual([{ status: 'fail' }]);
  });

  it('keeps a listed row when a read of it that started during the list fails', async () => {
    const slowList = deferred();
    invoke.mockImplementation((channel) => {
      if (channel === 'datastore:runner_entries:list_runner_entries') return slowList.promise;
      return Promise.reject(new Error('The database is unavailable'));
    });
    const { result } = renderHook(() => useRunnerEntries(RUN));

    await act(async () => notify({ requestUid: 'run-1' }));
    await act(async () => slowList.resolve(Object.values(stored)));

    expect(result.current.rows['run-1']).toEqual(stored['run-1']);
  });

  it('clears the stored runner requests of the collection and empties the rows', async () => {
    const { result } = renderHook(() => useRunnerEntries(RUN));
    await waitFor(() => expect(result.current.rows['run-1']).toBeDefined());

    await act(() => result.current.clear());

    expect(invoke).toHaveBeenCalledWith('datastore:runner_entries:delete_collection_runner_entries', { collection_uid: 'col-1' });
    expect(result.current.rows).toEqual({});
  });

  it('logs a failed clear instead of throwing', async () => {
    invoke.mockImplementation((channel) => (channel === 'datastore:runner_entries:delete_collection_runner_entries'
      ? Promise.reject(new Error('The database is unavailable'))
      : Promise.resolve([])));
    const { result } = renderHook(() => useRunnerEntries(RUN));

    await act(() => result.current.clear());

    expect(error).toHaveBeenCalled();
  });

  it('reads nothing until the workspace is known', () => {
    const { result } = renderHook(() => useRunnerEntries({ ...RUN, workspaceUid: undefined }));

    expect(result.current.rows).toEqual({});
    expect(invoke).not.toHaveBeenCalled();
  });
});
