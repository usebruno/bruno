import { useCallback } from 'react';
import usePagedEntries from 'hooks/usePagedEntries';
import { listTimelineEntries } from 'utils/request-logs';

const useTimelineEntries = ({ collectionUid, itemUid, pageLength, live = false, enabled = true }) => {
  const list = useCallback((page) => listTimelineEntries({ collectionUid, itemUid }, page), [collectionUid, itemUid]);
  return usePagedEntries({ list, live, enabled, pageLength });
};

export default useTimelineEntries;
