import { useEffect, useState } from 'react';
import { getRequestLogSummary, subscribeToStore } from 'utils/request-logs';

const useRequestLogSummary = (requestUid) => {
  const [stored, setStored] = useState({ requestUid: null, summary: null });

  useEffect(() => {
    if (!requestUid) return;
    const subscription = subscribeToStore(
      () => getRequestLogSummary(requestUid),
      (summary) => setStored({ requestUid, summary }),
      { live: true, shouldRead: (change) => !change || change.requestUid === requestUid }
    );
    return subscription.stop;
  }, [requestUid]);

  return stored.requestUid === requestUid ? stored.summary : null;
};

export default useRequestLogSummary;
