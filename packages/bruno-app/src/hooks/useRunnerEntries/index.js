import { useCallback, useEffect, useState } from 'react';
import { clearRunnerEntries, getRunnerEntry, listRunnerEntries, REQUEST_LOGS_CHANGED } from 'utils/request-logs';

const NO_ROWS = {};

const useRunnerEntries = ({ workspaceUid, collectionUid, iterationIndex, pageLength }) => {
  const key = workspaceUid && collectionUid ? JSON.stringify({ workspaceUid, collectionUid, iterationIndex, pageLength }) : null;
  const [listed, setListed] = useState({ key: null, rows: NO_ROWS });

  useEffect(() => {
    if (!key) return;
    const { pageLength: length, ...run } = JSON.parse(key);
    const latestRead = new Map();
    let readCount = 0;
    let active = true;
    setListed({ key, rows: NO_ROWS });

    const listAll = async () => {
      const readId = ++readCount;
      try {
        const rows = await listRunnerEntries(run, length);
        if (!active) return;
        setListed((current) => {
          const next = Object.fromEntries(Object.entries(current.rows).filter(([requestUid]) => latestRead.get(requestUid) > readId));
          rows.filter((row) => !(latestRead.get(row.requestUid) > readId)).forEach((row) => (next[row.requestUid] = row));
          return { key, rows: next };
        });
      } catch (error) {
        console.error('Failed to read the stored runner requests', error);
      }
    };

    const readOne = async (requestUid) => {
      const readId = ++readCount;
      latestRead.set(requestUid, readId);
      try {
        const row = await getRunnerEntry(run, requestUid);
        if (!active || !row || latestRead.get(requestUid) !== readId) return;
        setListed((current) => ({ key, rows: { ...current.rows, [requestUid]: row } }));
      } catch (error) {
        console.error('Failed to read a stored runner request', error);
      }
    };

    listAll();
    const stopListening = window.ipcRenderer.on(REQUEST_LOGS_CHANGED, (change) => {
      if (change?.requestUid) {
        readOne(change.requestUid);
      } else {
        listAll();
      }
    });
    return () => {
      active = false;
      stopListening();
    };
  }, [key]);

  const clear = useCallback(async () => {
    try {
      await clearRunnerEntries(collectionUid);
    } catch (error) {
      console.error('Failed to clear the stored runner requests', error);
    }
    setListed((current) => ({ ...current, rows: NO_ROWS }));
  }, [collectionUid]);

  return { rows: listed.key === key ? listed.rows : NO_ROWS, clear };
};

export default useRunnerEntries;
