import { useCallback } from 'react';
import { clearRunnerEntries } from 'utils/request-logs';

const useRunnerEntries = (collectionUid) => {
  const clear = useCallback(async () => {
    try {
      await clearRunnerEntries(collectionUid);
    } catch (error) {
      console.error('Failed to clear the stored runner requests', error);
    }
  }, [collectionUid]);

  return { clear };
};

export default useRunnerEntries;
