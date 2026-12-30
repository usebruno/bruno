import { renderHook, waitFor } from '@testing-library/react';
import useNetworkEntries from './index';

const rows = (count, prefix = 'req') => Array.from({ length: count }, (_, i) => ({ requestUid: `${prefix}-${i}` }));

describe('useNetworkEntries', () => {
  let invoke;

  beforeEach(() => {
    invoke = jest.fn().mockResolvedValue([]);
    window.ipcRenderer = { invoke, on: jest.fn(() => () => {}) };
  });

  afterEach(() => {
    delete window.ipcRenderer;
  });

  it('lists the network requests of every workspace with the enabled methods', async () => {
    invoke.mockResolvedValue(rows(1));
    const methods = ['GET', 'POST'];
    const { result } = renderHook(() => useNetworkEntries({ methods, pageLength: 200 }));

    await waitFor(() => expect(result.current.rows).toEqual(rows(1)));
    expect(invoke).toHaveBeenCalledWith('datastore:network_entries:list_network_entries', { methods: ['GET', 'POST'], offset: 0, limit: 200 });
  });

  it('lists again from the first page when the enabled methods change', async () => {
    const { rerender } = renderHook(({ methods }) => useNetworkEntries({ methods, pageLength: 200 }), { initialProps: { methods: ['GET'] } });
    await waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));

    rerender({ methods: ['POST'] });

    await waitFor(() => expect(invoke).toHaveBeenLastCalledWith('datastore:network_entries:list_network_entries', { methods: ['POST'], offset: 0, limit: 200 }));
  });

  it('reads a changed network request with the enabled methods', async () => {
    let notify;
    window.ipcRenderer.on = jest.fn((_channel, handler) => {
      notify = handler;
      return () => (notify = null);
    });
    const methods = ['POST'];
    renderHook(() => useNetworkEntries({ methods, pageLength: 200 }));
    await waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));

    notify({ requestUid: 'req-1' });

    await waitFor(() => expect(invoke).toHaveBeenCalledWith('datastore:network_entries:get_network_entry', { methods: ['POST'], request_uid: 'req-1' }));
  });

  it('lists nothing with no method enabled', () => {
    const methods = [];
    const { result } = renderHook(() => useNetworkEntries({ methods, pageLength: 200 }));

    expect(result.current.rows).toBeUndefined();
    expect(invoke).not.toHaveBeenCalled();
  });

  it('clears the network requests of every workspace', async () => {
    const methods = ['GET'];
    const { result } = renderHook(() => useNetworkEntries({ methods, pageLength: 200, enabled: false }));

    await result.current.clear();

    expect(invoke).toHaveBeenCalledWith('datastore:network_entries:delete_all_network_entries');
  });
});
