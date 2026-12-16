import usePagedEntries from 'hooks/usePagedEntries';
import { clearNetworkEntries, listNetworkEntries } from 'utils/request-logs';

const useNetworkEntries = ({ pageLength, live = false, enabled = true }) => {
  const entries = usePagedEntries({ list: listNetworkEntries, live, enabled, pageLength });

  return { ...entries, clear: clearNetworkEntries };
};

export default useNetworkEntries;
