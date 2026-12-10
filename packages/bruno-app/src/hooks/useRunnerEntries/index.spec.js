import { renderHook } from '@testing-library/react';
import useRunnerEntries from './index';

describe('useRunnerEntries', () => {
  let invoke;
  let error;

  beforeEach(() => {
    invoke = jest.fn().mockResolvedValue(undefined);
    window.ipcRenderer = { invoke };
    error = jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    error.mockRestore();
    delete window.ipcRenderer;
  });

  it('clears the stored runner requests of the collection', async () => {
    const { result } = renderHook(() => useRunnerEntries('col-1'));

    await result.current.clear();

    expect(invoke).toHaveBeenCalledWith('datastore:runner_entries:delete_collection_runner_entries', { collection_uid: 'col-1' });
  });

  it('logs a failed clear instead of rejecting', async () => {
    invoke.mockRejectedValue(new Error('database is unavailable'));
    const { result } = renderHook(() => useRunnerEntries('col-1'));

    await expect(result.current.clear()).resolves.toBeUndefined();
    expect(error).toHaveBeenCalledWith('Failed to clear the stored runner requests', expect.any(Error));
  });
});
