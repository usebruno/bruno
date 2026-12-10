import { useCallback } from 'react';
import usePagedEntries from 'hooks/usePagedEntries';
import { clearTimelineEntries, listTimelineEntries } from 'utils/request-logs';

const useTimelineEntries = ({ collectionUid, itemUid, live = false, enabled = true }) => {
  const list = useCallback((page) => listTimelineEntries({ collectionUid, itemUid }, page), [collectionUid, itemUid]);
  const entries = usePagedEntries({ list, live, enabled });
  const clear = useCallback(() => clearTimelineEntries({ collectionUid, itemUid }), [collectionUid, itemUid]);

  return { ...entries, clear };
};

export default useTimelineEntries;
