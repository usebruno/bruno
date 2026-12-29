import { useCallback, useEffect, useState } from 'react';
import { countNetworkEntriesByMethod } from 'utils/request-logs';

const useNetworkEntryCounts = ({ enabled }) => {
  const [counts, setCounts] = useState({});

  const reload = useCallback(() => countNetworkEntriesByMethod()
    .then(setCounts)
    .catch((error) => console.error('Failed to count the network requests', error)), []);

  useEffect(() => {
    if (enabled) reload();
  }, [enabled, reload]);

  return { counts, reload };
};

export default useNetworkEntryCounts;
