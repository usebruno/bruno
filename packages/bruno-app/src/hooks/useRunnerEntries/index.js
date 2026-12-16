import { useCallback, useEffect, useState } from 'react';
import { clearRunnerEntries, getRunnerEntry, listRunnerEntries, REQUEST_LOGS_CHANGED } from 'utils/request-logs';

const NO_ROWS = {};

const mergeNewerReads = (currentRows, listedRows, latestRead, readId) => {
  const isNewer = (requestUid) => latestRead.get(requestUid) > readId;
  const keptRows = Object.entries(currentRows).filter(([requestUid]) => isNewer(requestUid));
  const freshRows = listedRows.filter((row) => !isNewer(row.requestUid)).map((row) => [row.requestUid, row]);
  return Object.fromEntries([...keptRows, ...freshRows]);
};

const useRunnerEntries = ({ workspaceUid, collectionUid, iterationIndex, pageLength }) => {
  const key = workspaceUid && collectionUid ? `${workspaceUid}:${collectionUid}:${iterationIndex}:${pageLength}` : null;
  const [listed, setListed] = useState({ key: null, rows: NO_ROWS });

  useEffect(() => {
    if (!key) return;
    const run = { workspaceUid, collectionUid, iterationIndex };
    const latestRead = new Map();
    let readCount = 0;
    let active = true;
    setListed({ key, rows: NO_ROWS });

    const listAll = async () => {
      const readId = ++readCount;
      try {
        const rows = await listRunnerEntries(run, pageLength);
        if (!active) return;
        setListed((current) => ({ key, rows: mergeNewerReads(current.rows, rows, latestRead, readId) }));
      } catch (error) {
        console.error('Failed to read the stored runner requests', error);
      }
    };

    const readOne = async (requestUid) => {
      const readId = ++readCount;
      try {
        const row = await getRunnerEntry(run, requestUid);
        if (!active || !row || latestRead.get(requestUid) > readId) return;
        latestRead.set(requestUid, readId);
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
  }, [key, workspaceUid, collectionUid, iterationIndex, pageLength]);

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
