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

  describe('when the stored entries change', () => {
    const live = { collectionUid: 'col-1', itemUid: 'item-1', pageLength: 200 };
    const LIST = 'datastore:timeline_entries:list_timeline_entries';
    const GET = 'datastore:timeline_entries:get_timeline_entry';
    const page = (count, prefix, newest) => Array.from({ length: count }, (_, i) => ({ requestUid: `${prefix}-${i}`, createdAt: newest - i }));
    let pages;
    let stored;

    beforeEach(() => {
      pages = [];
      stored = {};
      invoke.mockImplementation((channel, params) => {
        if (channel === LIST) {
          const next = pages.shift();
          return typeof next === 'function' ? next() : next ?? Promise.resolve([]);
        }
        if (channel === GET) return stored[params.request_uid] ?? Promise.resolve(undefined);
        return Promise.resolve(undefined);
      });
    });

    const listed = async (...listedPages) => {
      pages = listedPages.map((rows) => Promise.resolve(rows));
      const hook = renderHook(() => useTimelineEntries(live));
      await waitFor(() => expect(hook.result.current.rows).toHaveLength(listedPages[0].length));
      return hook;
    };

    const later = () => {
      let resolve;
      const promise = new Promise((r) => (resolve = r));
      return { promise, resolve };
    };

    it('says whether there is another page', async () => {
      const { result } = await listed(page(200, 'req', 1000), page(5, 'older', 800));
      expect(result.current.hasMore).toBe(true);

      await act(async () => result.current.loadMore());

      await waitFor(() => expect(result.current.hasMore).toBe(false));
    });

    it('reads only the entry a notification names and puts a new one first', async () => {
      const { result } = await listed(page(3, 'req', 1000));
      stored['new-0'] = Promise.resolve({ requestUid: 'new-0', createdAt: 2000 });

      act(() => notify({ requestUid: 'new-0' }));

      await waitFor(() => expect(result.current.rows[0]).toEqual({ requestUid: 'new-0', createdAt: 2000 }));
      expect(result.current.rows).toHaveLength(4);
      expect(invoke.mock.calls.filter(([channel]) => channel === LIST)).toHaveLength(1);
      expect(invoke).toHaveBeenCalledWith(GET, { collection_uid: 'col-1', item_uid: 'item-1', request_uid: 'new-0' });
    });

    it('replaces a loaded entry where it is when it changes', async () => {
      const { result } = await listed(page(3, 'req', 1000));
      stored['req-1'] = Promise.resolve({ requestUid: 'req-1', createdAt: 999, status: 200 });

      act(() => notify({ requestUid: 'req-1' }));

      await waitFor(() => expect(result.current.rows[1].status).toBe(200));
      expect(result.current.rows.map((row) => row.requestUid)).toEqual(['req-0', 'req-1', 'req-2']);
    });

    it('ignores an entry that is not part of this timeline', async () => {
      const { result } = await listed(page(3, 'req', 1000));

      await act(async () => notify({ requestUid: 'other-item' }));

      expect(result.current.rows).toHaveLength(3);
    });

    it('leaves an entry older than the loaded pages to the next page', async () => {
      const { result } = await listed(page(200, 'req', 1000));
      stored['old-0'] = Promise.resolve({ requestUid: 'old-0', createdAt: 1 });

      await act(async () => notify({ requestUid: 'old-0' }));

      expect(result.current.rows.some((row) => row.requestUid === 'old-0')).toBe(false);
    });

    it('lists only the first page again after a clear', async () => {
      const { result } = await listed(page(200, 'req', 1000), page(5, 'older', 800));
      await act(async () => result.current.loadMore());
      await waitFor(() => expect(result.current.rows).toHaveLength(205));

      act(() => notify());

      await waitFor(() => expect(result.current.rows).toEqual([]));
      expect(result.current.hasMore).toBe(false);
    });

    it('skips reading a change that is already waiting to be read', async () => {
      await listed(page(3, 'req', 1000));
      const slowRead = later();
      stored['req-0'] = slowRead.promise;
      act(() => notify({ requestUid: 'req-0' }));
      stored['req-0'] = Promise.resolve({ requestUid: 'req-0', createdAt: 1000 });

      act(() => notify({ requestUid: 'req-0' }));
      act(() => notify({ requestUid: 'req-0' }));
      await act(async () => slowRead.resolve({ requestUid: 'req-0', createdAt: 1000 }));

      await waitFor(() => expect(invoke.mock.calls.filter(([channel]) => channel === GET)).toHaveLength(2));
    });

    it('keeps a new entry that ties with the last loaded one on time but comes first in the list order', async () => {
      const { result } = await listed([{ requestUid: 'req-0', createdAt: 100, entryId: 5 }, ...page(199, 'old', 99)]);
      stored['new-0'] = Promise.resolve({ requestUid: 'new-0', createdAt: 100, entryId: 9 });

      await act(async () => notify({ requestUid: 'new-0' }));

      expect(result.current.rows[0]).toEqual({ requestUid: 'new-0', createdAt: 100, entryId: 9 });
    });

    it('lists the first page again when a change arrives after the first list failed', async () => {
      pages = [() => Promise.reject(new Error('The database is unavailable')), Promise.resolve(page(2, 'req', 1000))];
      const { result } = renderHook(() => useTimelineEntries(live));
      await waitFor(() => expect(invoke.mock.calls.filter(([channel]) => channel === LIST)).toHaveLength(1));
      expect(result.current.rows).toBeUndefined();

      act(() => notify({ requestUid: 'req-0' }));

      await waitFor(() => expect(result.current.rows).toHaveLength(2));
      expect(invoke.mock.calls.filter(([channel]) => channel === GET)).toHaveLength(0);
    });

    it('shows nothing from the previous item while the new item lists, and does not page on its rows', async () => {
      pages = [Promise.resolve(page(200, 'item1', 1000)), () => Promise.reject(new Error('The database is unavailable'))];
      const { result, rerender } = renderHook(({ itemUid }) => useTimelineEntries({ ...live, itemUid }), { initialProps: { itemUid: 'item-1' } });
      await waitFor(() => expect(result.current.rows).toHaveLength(200));

      rerender({ itemUid: 'item-2' });
      expect(result.current.rows).toBeUndefined();
      expect(result.current.hasMore).toBe(false);
      await waitFor(() => expect(invoke.mock.calls.filter(([channel]) => channel === LIST)).toHaveLength(2));

      await act(async () => result.current.loadMore());

      expect(invoke.mock.calls.filter(([channel]) => channel === LIST)).toHaveLength(2);
      expect(result.current.rows).toBeUndefined();
    });

    it('applies a clear after an entry read that was already running', async () => {
      const { result } = await listed(page(3, 'req', 1000));
      const staleRead = later();
      stored['new-0'] = staleRead.promise;

      act(() => notify({ requestUid: 'new-0' }));
      act(() => notify());
      await act(async () => staleRead.resolve({ requestUid: 'new-0', createdAt: 2000 }));

      await waitFor(() => expect(result.current.rows).toEqual([]));
    });

    it('applies a clear after an older page that was already loading', async () => {
      const olderPage = later();
      const { result } = await listed(page(200, 'req', 1000), olderPage.promise);

      act(() => result.current.loadMore());
      act(() => notify());
      await act(async () => olderPage.resolve(page(5, 'older', 800)));

      await waitFor(() => expect(result.current.rows).toEqual([]));
      expect(result.current.hasMore).toBe(false);
    });

    it('reads one change at a time, so the last change of an entry is the one shown', async () => {
      const { result } = await listed(page(3, 'req', 1000));
      const slowRead = later();
      stored['req-0'] = slowRead.promise;
      act(() => notify({ requestUid: 'req-0' }));
      act(() => notify({ requestUid: 'req-0' }));
      stored['req-0'] = Promise.resolve({ requestUid: 'req-0', createdAt: 1000, status: 500 });
      expect(invoke.mock.calls.filter(([channel]) => channel === GET)).toHaveLength(1);

      await act(async () => slowRead.resolve({ requestUid: 'req-0', createdAt: 1000, status: 200 }));

      await waitFor(() => expect(result.current.rows[0].status).toBe(500));
      expect(invoke.mock.calls.filter(([channel]) => channel === GET)).toHaveLength(2);
    });
  });
});
