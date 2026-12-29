import { act, renderHook, waitFor } from '@testing-library/react';
import useNetworkEntryCounts from './index';

describe('useNetworkEntryCounts', () => {
  let invoke;

  beforeEach(() => {
    invoke = jest.fn().mockResolvedValue({ GET: 3, POST: 1 });
    window.ipcRenderer = { invoke };
  });

  afterEach(() => {
    delete window.ipcRenderer;
  });

  it('counts the stored network requests of every method', async () => {
    const { result } = renderHook(() => useNetworkEntryCounts({ enabled: true }));

    await waitFor(() => expect(result.current.counts).toEqual({ GET: 3, POST: 1 }));
    expect(invoke).toHaveBeenCalledWith('datastore:network_entries:count_network_entries_by_method');
  });

  it('counts nothing while disabled', () => {
    const { result } = renderHook(() => useNetworkEntryCounts({ enabled: false }));

    expect(result.current.counts).toEqual({});
    expect(invoke).not.toHaveBeenCalled();
  });

  it('counts again on reload', async () => {
    const { result } = renderHook(() => useNetworkEntryCounts({ enabled: true }));
    await waitFor(() => expect(result.current.counts).toEqual({ GET: 3, POST: 1 }));

    invoke.mockResolvedValue({});
    await act(() => result.current.reload());

    expect(result.current.counts).toEqual({});
  });

  it('keeps the last counts when counting fails', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    const { result } = renderHook(() => useNetworkEntryCounts({ enabled: true }));
    await waitFor(() => expect(result.current.counts).toEqual({ GET: 3, POST: 1 }));

    invoke.mockRejectedValue(new Error('boom'));
    await act(() => result.current.reload());

    expect(result.current.counts).toEqual({ GET: 3, POST: 1 });
    console.error.mockRestore();
  });
});
