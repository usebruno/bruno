import { useCallback } from 'react';
import usePagedEntries from 'hooks/usePagedEntries';
import { clearNetworkEntries, listNetworkEntries } from 'utils/request-logs';

const useNetworkEntries = ({ methods, pageLength, live = false, enabled = true }) => {
  const list = useCallback((page) => listNetworkEntries({ methods, ...page }), [methods]);
  const entries = usePagedEntries({ list, live, enabled: enabled && methods.length > 0, pageLength });

  return { ...entries, clear: clearNetworkEntries };
};

export default useNetworkEntries;
