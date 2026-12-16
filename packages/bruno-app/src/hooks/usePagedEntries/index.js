import { useEffect, useState } from 'react';
import { subscribeToStore } from 'utils/request-logs';

const usePagedEntries = ({ list, live, enabled, pageLength }) => {
  const [listed, setListed] = useState({ list: null, rows: undefined });

  useEffect(() => {
    if (!enabled) return;
    const firstPage = subscribeToStore(
      () => list({ offset: 0, limit: pageLength }),
      (rows) => setListed({ list, rows }),
      { live }
    );
    return firstPage.stop;
  }, [list, live, enabled, pageLength]);

  return { rows: listed.list === list ? listed.rows : undefined };
};

export default usePagedEntries;
