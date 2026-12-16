import { act, renderHook, waitFor } from '@testing-library/react';
import useRequestLogSummary from './index';

describe('useRequestLogSummary', () => {
  let invoke;
  let notify;
  let summary;

  beforeEach(() => {
    summary = { requestUid: 'req-1', status: 200, tests: [{ status: 'pass' }], assertions: null };
    invoke = jest.fn(() => Promise.resolve(summary));
    window.ipcRenderer = {
      invoke,
      on: jest.fn((_channel, handler) => {
        notify = handler;
        return () => (notify = null);
      })
    };
  });

  afterEach(() => {
    delete window.ipcRenderer;
  });

  it('reads the summary of the request', async () => {
    const { result } = renderHook(() => useRequestLogSummary('req-1'));

    await waitFor(() => expect(result.current).toEqual(summary));
    expect(invoke).toHaveBeenCalledWith('datastore:request_logs:get_request_log_summary', { request_uid: 'req-1' });
  });

  it('reads again only when its own request changes or the logs are cleared', async () => {
    const { result } = renderHook(() => useRequestLogSummary('req-1'));
    await waitFor(() => expect(result.current).toEqual(summary));

    await act(async () => notify({ requestUid: 'req-2', part: 'results' }));
    expect(invoke).toHaveBeenCalledTimes(1);

    summary = { ...summary, tests: [{ status: 'fail' }] };
    act(() => notify({ requestUid: 'req-1', part: 'results' }));
    await waitFor(() => expect(result.current.tests).toEqual([{ status: 'fail' }]));

    act(() => notify());
    await waitFor(() => expect(invoke).toHaveBeenCalledTimes(3));
  });

  it('reads nothing without a request uid', () => {
    const { result } = renderHook(() => useRequestLogSummary(undefined));

    expect(result.current).toBeNull();
    expect(invoke).not.toHaveBeenCalled();
  });
});
