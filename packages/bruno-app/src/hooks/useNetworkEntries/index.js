import { useCallback } from 'react';
import usePagedEntries from 'hooks/usePagedEntries';
import { clearNetworkEntries, getNetworkEntry, listNetworkEntries } from 'utils/request-logs';

const useNetworkEntries = ({ methods, pageLength, enabled = true }) => {
  const list = useCallback((page) => listNetworkEntries({ methods, ...page }), [methods]);
  const get = useCallback((requestUid) => getNetworkEntry({ methods }, requestUid), [methods]);
  const entries = usePagedEntries({ list, get, enabled: enabled && methods.length > 0, pageLength });

  return { ...entries, clear: clearNetworkEntries };
};

export default useNetworkEntries;
