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

  it('loads the next page and skips rows it already has', async () => {
    invoke.mockResolvedValueOnce(rows(200)).mockResolvedValueOnce([{ requestUid: 'req-199' }, { requestUid: 'more-0' }]);
    const { result } = renderHook(() => useTimelineEntries({ collectionUid: 'col-1', itemUid: 'item-1', pageLength: 200 }));
    await waitFor(() => expect(result.current.rows).toHaveLength(200));

    await act(async () => result.current.loadMore());

    await waitFor(() => expect(result.current.rows).toHaveLength(201));
    expect(result.current.rows.at(-1)).toEqual({ requestUid: 'more-0' });
    expect(invoke).toHaveBeenLastCalledWith('datastore:timeline_entries:list_timeline_entries', expect.objectContaining({ offset: 200 }));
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

  describe('while live', () => {
    const live = { collectionUid: 'col-1', itemUid: 'item-1', pageLength: 200, live: true };

    const loadTwoPages = async () => {
      invoke.mockResolvedValueOnce(rows(200)).mockResolvedValueOnce(rows(5, 'older'));
      const hook = renderHook(() => useTimelineEntries(live));
      await waitFor(() => expect(hook.result.current.rows).toHaveLength(200));
      await act(async () => hook.result.current.loadMore());
      await waitFor(() => expect(hook.result.current.rows).toHaveLength(205));
      return hook;
    };

    it('says whether there is another page', async () => {
      invoke.mockResolvedValueOnce(rows(200)).mockResolvedValueOnce(rows(5, 'older'));
      const { result } = renderHook(() => useTimelineEntries(live));
      await waitFor(() => expect(result.current.hasMore).toBe(true));

      await act(async () => result.current.loadMore());

      await waitFor(() => expect(result.current.hasMore).toBe(false));
    });

    it('keeps the loaded pages when one request changes, and puts new requests first', async () => {
      const { result } = await loadTwoPages();
      invoke.mockResolvedValueOnce([{ requestUid: 'new-0' }, ...rows(199)]);

      act(() => notify({ requestUid: 'new-0' }));

      await waitFor(() => expect(result.current.rows[0]).toEqual({ requestUid: 'new-0' }));
      expect(result.current.rows).toHaveLength(206);
      expect(result.current.rows.at(-1)).toEqual({ requestUid: 'older-4' });
    });

    it('drops a read that started before a clear', async () => {
      let resolveStale;
      invoke.mockResolvedValueOnce(rows(3));
      const { result } = renderHook(() => useTimelineEntries(live));
      await waitFor(() => expect(result.current.rows).toHaveLength(3));
      invoke.mockReturnValueOnce(new Promise((resolve) => (resolveStale = resolve))).mockResolvedValueOnce([]);

      act(() => notify({ requestUid: 'req-3' }));
      act(() => notify());
      await act(async () => resolveStale(rows(4)));

      await waitFor(() => expect(result.current.rows).toEqual([]));
      expect(result.current.hasMore).toBe(false);
    });

    it('drops an older page that started loading before a clear', async () => {
      let resolveOlder;
      invoke.mockResolvedValueOnce(rows(200));
      const { result } = renderHook(() => useTimelineEntries(live));
      await waitFor(() => expect(result.current.rows).toHaveLength(200));
      invoke.mockReturnValueOnce(new Promise((resolve) => (resolveOlder = resolve))).mockResolvedValueOnce([]);

      act(() => result.current.loadMore());
      act(() => notify());
      await waitFor(() => expect(result.current.rows).toEqual([]));
      await act(async () => resolveOlder(rows(5, 'older')));

      expect(result.current.rows).toEqual([]);
    });

    it('lists only the first page again after a clear', async () => {
      const { result } = await loadTwoPages();
      invoke.mockResolvedValueOnce([]);

      act(() => notify());

      await waitFor(() => expect(result.current.rows).toEqual([]));
    });
  });
});
