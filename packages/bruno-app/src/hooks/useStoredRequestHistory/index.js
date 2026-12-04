import { useEffect, useState } from 'react';

const useStoredRequestHistory = (id) => {
  const [result, setResult] = useState(null);

  useEffect(() => {
    if (!id) {
      setResult(null);
      return;
    }

    let active = true;
    window.ipcRenderer.invoke('datastore:request_history:get_request_history', { id })
      .then((exchange) => {
        if (active) setResult({ id, exchange });
      })
      .catch(() => {
        if (active) setResult({ id, exchange: null });
      });
    return () => {
      active = false;
    };
  }, [id]);

  // undefined means the read is pending; null means the stored entry is unavailable.
  return result?.id === id ? result?.exchange : undefined;
};

export default useStoredRequestHistory;
