import { useCallback, useEffect, useRef, useState } from 'react';
import { subscribeToStore } from 'utils/request-logs';

const PAGE_LENGTH = 200;
const NOT_LISTED = { rows: undefined, hasMore: false };

const appendPage = (rows, page) => {
  const loaded = new Set(rows.map((row) => row.requestUid));
  return [...rows, ...page.filter((row) => !loaded.has(row.requestUid))];
};

const usePagedEntries = ({ list, live, enabled }) => {
  const [listed, setListed] = useState({ list: null, rows: undefined, hasMore: false });
  const subscription = useRef(null);
  const isLoadingMore = useRef(false);

  const readPage = useCallback((offset) => list({ offset, limit: PAGE_LENGTH }), [list]);

  useEffect(() => {
    if (!enabled) return;
    const firstPage = subscribeToStore(
      () => readPage(0),
      (page) => setListed({ list, rows: page, hasMore: page.length === PAGE_LENGTH }),
      { live }
    );
    subscription.current = firstPage;
    return () => {
      firstPage.stop();
      subscription.current = null;
    };
  }, [readPage, list, live, enabled]);

  const current = listed.list === list ? listed : NOT_LISTED;

  const reload = useCallback(() => subscription.current?.reload(), []);

  const loadMore = useCallback(() => {
    if (!current.hasMore || isLoadingMore.current) return;
    isLoadingMore.current = true;
    readPage(current.rows.length)
      .then((page) => setListed((latest) => (latest.list === list
        ? { list, rows: appendPage(latest.rows, page), hasMore: page.length === PAGE_LENGTH }
        : latest)))
      .catch((error) => console.error('Failed to read stored entries', error))
      .finally(() => (isLoadingMore.current = false));
  }, [current, readPage, list]);

  return { rows: current.rows, loadMore, reload };
};

export default usePagedEntries;
