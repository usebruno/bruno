import { act, renderHook, waitFor } from '@testing-library/react';
import useRequestLog from './index';

const CHANNEL = 'datastore:request_logs:get_request_log';

const LOG = {
  request: { method: 'GET', url: 'https://example.com/userinfo', headers: {} },
  response: { status: 200, statusText: 'OK', data: { ok: true } },
  tests: null,
  assertions: null
};

describe('useRequestLog', () => {
  let invoke;

  beforeEach(() => {
    invoke = jest.fn().mockResolvedValue(LOG);
    window.ipcRenderer = { invoke };
  });

  afterEach(() => {
    delete window.ipcRenderer;
  });

  it('reads the log of the request', async () => {
    const { result } = renderHook(() => useRequestLog({ requestUid: 'req-1' }));

    await waitFor(() => expect(result.current).toEqual(LOG));
    expect(invoke).toHaveBeenCalledWith(CHANNEL, { request_uid: 'req-1', max_preview_size_mb: undefined });
  });

  it('passes the max preview size and reads again when it changes', async () => {
    const { rerender } = renderHook(({ size }) => useRequestLog({ requestUid: 'req-1', maxPreviewSizeMB: size }), {
      initialProps: { size: 10 }
    });
    await waitFor(() => expect(invoke).toHaveBeenCalledWith(CHANNEL, { request_uid: 'req-1', max_preview_size_mb: 10 }));

    rerender({ size: 30 });

    await waitFor(() => expect(invoke).toHaveBeenLastCalledWith(CHANNEL, { request_uid: 'req-1', max_preview_size_mb: 30 }));
  });

  it.each([
    ['disabled', { requestUid: 'req-1', enabled: false }],
    ['without a request uid', { requestUid: undefined }]
  ])('reads nothing when %s', (_, options) => {
    const { result } = renderHook(() => useRequestLog(options));

    expect(result.current).toEqual({});
    expect(invoke).not.toHaveBeenCalled();
  });

  it('reads a live log again only when its own request changes or the logs are cleared', async () => {
    let notify;
    window.ipcRenderer.on = jest.fn((_channel, handler) => {
      notify = handler;
      return () => (notify = null);
    });
    renderHook(() => useRequestLog({ requestUid: 'req-1', live: true }));
    await waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));

    await act(async () => notify({ requestUid: 'req-2' }));
    expect(invoke).toHaveBeenCalledTimes(1);

    act(() => notify({ requestUid: 'req-1' }));
    await waitFor(() => expect(invoke).toHaveBeenCalledTimes(2));

    act(() => notify());
    await waitFor(() => expect(invoke).toHaveBeenCalledTimes(3));
  });

  it('returns nothing for another request until its log is read', async () => {
    let resolveSecond;
    invoke.mockResolvedValueOnce(LOG).mockReturnValueOnce(new Promise((resolve) => (resolveSecond = resolve)));
    const { result, rerender } = renderHook(({ requestUid }) => useRequestLog({ requestUid }), {
      initialProps: { requestUid: 'req-1' }
    });
    await waitFor(() => expect(result.current).toEqual(LOG));

    rerender({ requestUid: 'req-2' });
    expect(result.current).toEqual({});

    await act(async () => resolveSecond({ ...LOG, tests: [] }));
    expect(result.current.tests).toEqual([]);
  });
});
