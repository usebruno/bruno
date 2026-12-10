import { act, renderHook, waitFor } from '@testing-library/react';
import useTimelineEntries from './index';

const rows = (count, prefix = 'req') => Array.from({ length: count }, (_, i) => ({ requestUid: `${prefix}-${i}` }));

describe('useTimelineEntries', () => {
  let invoke;

  beforeEach(() => {
    invoke = jest.fn().mockResolvedValue([]);
    window.ipcRenderer = { invoke };
  });

  afterEach(() => {
    delete window.ipcRenderer;
  });

  it('lists the first page of the item timeline', async () => {
    invoke.mockResolvedValue(rows(2));
    const { result } = renderHook(() => useTimelineEntries({ collectionUid: 'col-1', itemUid: 'item-1' }));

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
    const { result } = renderHook(() => useTimelineEntries({ collectionUid: 'col-1', itemUid: 'item-1' }));
    await waitFor(() => expect(result.current.rows).toHaveLength(200));

    await act(async () => result.current.loadMore());

    await waitFor(() => expect(result.current.rows).toHaveLength(201));
    expect(result.current.rows.at(-1)).toEqual({ requestUid: 'more-0' });
    expect(invoke).toHaveBeenLastCalledWith('datastore:timeline_entries:list_timeline_entries', expect.objectContaining({ offset: 200 }));
  });

  it('clears the item timeline without listing it when disabled', async () => {
    const { result } = renderHook(() => useTimelineEntries({ collectionUid: 'col-1', itemUid: 'item-1', enabled: false }));

    await result.current.clear();

    expect(invoke).toHaveBeenCalledTimes(1);
    expect(invoke).toHaveBeenCalledWith('datastore:timeline_entries:delete_item_timeline_entries', { collection_uid: 'col-1', item_uid: 'item-1' });
    expect(result.current.rows).toBeUndefined();
  });
});
