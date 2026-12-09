import { useEffect, useState } from 'react';
import { getStoredExchange, subscribeToStore } from 'utils/request-exchanges';

const NO_EXCHANGE = {};

const useStoredExchange = ({ requestUid, live = false, enabled = true }) => {
  const [stored, setStored] = useState({ requestUid: null, exchange: NO_EXCHANGE });
  const isEnabled = enabled && Boolean(requestUid);

  useEffect(() => {
    if (!isEnabled) return;
    const subscription = subscribeToStore(
      () => getStoredExchange(requestUid),
      (exchange) => setStored({ requestUid, exchange: exchange || NO_EXCHANGE }),
      { live }
    );
    return subscription.stop;
  }, [requestUid, live, isEnabled]);

  return isEnabled && stored.requestUid === requestUid ? stored.exchange : NO_EXCHANGE;
};

export default useStoredExchange;
