import { renderHook, waitFor } from '@testing-library/react';
import useNetworkEntries from './index';

const rows = (count, prefix = 'req') => Array.from({ length: count }, (_, i) => ({ requestUid: `${prefix}-${i}` }));

describe('useNetworkEntries', () => {
  let invoke;

  beforeEach(() => {
    invoke = jest.fn().mockResolvedValue([]);
    window.ipcRenderer = { invoke };
  });

  afterEach(() => {
    delete window.ipcRenderer;
  });

  it('lists the network requests of every workspace', async () => {
    invoke.mockResolvedValue(rows(1));
    const { result } = renderHook(() => useNetworkEntries({ pageLength: 200 }));

    await waitFor(() => expect(result.current.rows).toEqual(rows(1)));
    expect(invoke).toHaveBeenCalledWith('datastore:network_entries:list_network_entries', { offset: 0, limit: 200 });
  });

  it('clears the network requests of every workspace', async () => {
    const { result } = renderHook(() => useNetworkEntries({ pageLength: 200, enabled: false }));

    await result.current.clear();

    expect(invoke).toHaveBeenCalledWith('datastore:network_entries:delete_all_network_entries');
  });
});
