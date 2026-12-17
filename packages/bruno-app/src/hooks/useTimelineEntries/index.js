import { useCallback } from 'react';
import usePagedEntries from 'hooks/usePagedEntries';
import { getTimelineEntry, listTimelineEntries } from 'utils/request-logs';

const useTimelineEntries = ({ collectionUid, itemUid, pageLength, enabled = true }) => {
  const list = useCallback((page) => listTimelineEntries({ collectionUid, itemUid }, page), [collectionUid, itemUid]);
  const get = useCallback((requestUid) => getTimelineEntry({ collectionUid, itemUid }, requestUid), [collectionUid, itemUid]);
  return usePagedEntries({ list, get, enabled, pageLength });
};

export default useTimelineEntries;
