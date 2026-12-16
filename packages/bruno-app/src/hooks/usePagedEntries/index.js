import { useCallback, useEffect, useRef, useState } from 'react';
import { subscribeToStore } from 'utils/request-logs';

const NOT_LISTED = { rows: undefined, hasMore: false };

const appendPage = (rows, page) => {
  const loaded = new Set(rows.map((row) => row.requestUid));
  return [...rows, ...page.filter((row) => !loaded.has(row.requestUid))];
};

const mergeFirstPage = (rows, page) => {
  const refreshed = new Set(page.map((row) => row.requestUid));
  return [...page, ...rows.filter((row) => !refreshed.has(row.requestUid))];
};

const usePagedEntries = ({ list, live, enabled, pageLength }) => {
  const [listed, setListed] = useState({ list: null, generation: 0, rows: undefined, hasMore: false });
  const generation = useRef(0);
  const isLoadingMore = useRef(false);

  const readPage = useCallback((offset) => list({ offset, limit: pageLength }), [list, pageLength]);

  useEffect(() => {
    if (!enabled) return;
    const firstPage = subscribeToStore(
      () => {
        const startedIn = generation.current;
        return readPage(0).then((page) => ({ page, startedIn }));
      },
      ({ page, startedIn }) => {
        if (startedIn !== generation.current) return;
        setListed((latest) => (latest.list === list && latest.generation === startedIn && latest.rows
          ? { ...latest, rows: mergeFirstPage(latest.rows, page) }
          : { list, generation: startedIn, rows: page, hasMore: page.length === pageLength }));
      },
      {
        live,
        shouldRead: (change) => {
          if (!change) generation.current += 1;
          return true;
        }
      }
    );
    return firstPage.stop;
  }, [readPage, list, live, enabled, pageLength]);

  const current = listed.list === list ? listed : NOT_LISTED;

  const loadMore = useCallback(() => {
    if (!current.hasMore || isLoadingMore.current) return;
    isLoadingMore.current = true;
    const startedIn = generation.current;
    readPage(current.rows.length)
      .then((page) => setListed((latest) => (latest.list === list && latest.generation === startedIn && startedIn === generation.current
        ? { ...latest, rows: appendPage(latest.rows, page), hasMore: page.length === pageLength }
        : latest)))
      .catch((error) => console.error('Failed to read stored entries', error))
      .finally(() => (isLoadingMore.current = false));
  }, [current, readPage, list, pageLength]);

  return { rows: current.rows, hasMore: current.hasMore, loadMore };
};

export default usePagedEntries;
