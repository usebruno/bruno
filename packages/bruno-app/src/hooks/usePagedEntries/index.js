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
  const [listed, setListed] = useState({ list: null, rows: undefined, hasMore: false });
  const isLoadingMore = useRef(false);

  const readPage = useCallback((offset) => list({ offset, limit: pageLength }), [list, pageLength]);

  useEffect(() => {
    if (!enabled) return;
    let replaceRows = true;
    const firstPage = subscribeToStore(
      () => readPage(0),
      (page) => {
        const replace = replaceRows;
        replaceRows = false;
        setListed((current) => (replace || current.list !== list || !current.rows
          ? { list, rows: page, hasMore: page.length === pageLength }
          : { list, rows: mergeFirstPage(current.rows, page), hasMore: current.hasMore }));
      },
      {
        live,
        shouldRead: (change) => {
          if (!change) replaceRows = true;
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
    readPage(current.rows.length)
      .then((page) => setListed((latest) => (latest.list === list
        ? { list, rows: appendPage(latest.rows, page), hasMore: page.length === pageLength }
        : latest)))
      .catch((error) => console.error('Failed to read stored entries', error))
      .finally(() => (isLoadingMore.current = false));
  }, [current, readPage, list, pageLength]);

  return { rows: current.rows, hasMore: current.hasMore, loadMore };
};

export default usePagedEntries;
