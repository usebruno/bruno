import { useEffect, useState } from 'react';
import { getRequestLog, subscribeToStore } from 'utils/request-logs';

const NO_LOG = {};

const useRequestLog = ({ requestUid, maxPreviewSizeMB, live = false, enabled = true }) => {
  const [stored, setStored] = useState({ requestUid: null, log: NO_LOG });
  const isEnabled = enabled && Boolean(requestUid);

  useEffect(() => {
    if (!isEnabled) return;
    const subscription = subscribeToStore(
      () => getRequestLog(requestUid, { maxPreviewSizeMB }),
      (log) => setStored({ requestUid, log: log || NO_LOG }),
      { live, shouldRead: (change) => !change || change.requestUid === requestUid }
    );
    return subscription.stop;
  }, [requestUid, maxPreviewSizeMB, live, isEnabled]);

  return isEnabled && stored.requestUid === requestUid ? stored.log : NO_LOG;
};

export default useRequestLog;
