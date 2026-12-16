import { act, renderHook, waitFor } from '@testing-library/react';
import useTimelineEntries from './index';

const rows = (count, prefix = 'req') => Array.from({ length: count }, (_, i) => ({ requestUid: `${prefix}-${i}` }));

describe('useTimelineEntries', () => {
  let invoke;
  let notify;

  beforeEach(() => {
    invoke = jest.fn().mockResolvedValue([]);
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

  it('lists the first page of the item timeline', async () => {
    invoke.mockResolvedValue(rows(2));
    const { result } = renderHook(() => useTimelineEntries({ collectionUid: 'col-1', itemUid: 'item-1', pageLength: 200 }));

    await waitFor(() => expect(result.current.rows).toEqual(rows(2)));
    expect(invoke).toHaveBeenCalledWith('datastore:timeline_entries:list_timeline_entries', {
      collection_uid: 'col-1',
      item_uid: 'item-1',
      offset: 0,
      limit: 200
    });
  });

  it('lists pages of the length the caller asks for', async () => {
    renderHook(() => useTimelineEntries({ collectionUid: 'col-1', itemUid: 'item-1', pageLength: 50 }));

    await waitFor(() => expect(invoke).toHaveBeenCalledWith('datastore:timeline_entries:list_timeline_entries', expect.objectContaining({ limit: 50 })));
  });

  it('lists nothing while disabled', () => {
    const { result } = renderHook(() => useTimelineEntries({ collectionUid: 'col-1', itemUid: 'item-1', pageLength: 200, enabled: false }));

    expect(invoke).not.toHaveBeenCalled();
    expect(result.current.rows).toBeUndefined();
  });

  it('lists the first page again when a stored request changes, while live', async () => {
    invoke.mockResolvedValueOnce(rows(1)).mockResolvedValueOnce(rows(2));
    const { result } = renderHook(() => useTimelineEntries({ collectionUid: 'col-1', itemUid: 'item-1', pageLength: 200, live: true }));
    await waitFor(() => expect(result.current.rows).toEqual(rows(1)));

    act(() => notify({ requestUid: 'req-1', part: 'response' }));

    await waitFor(() => expect(result.current.rows).toEqual(rows(2)));
  });
});
