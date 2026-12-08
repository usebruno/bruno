import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { listStoredEntries, subscribeToStore } from 'utils/request-exchanges';

const PAGE_LENGTH = 200;
const NOT_LISTED = { rows: undefined, hasMore: false };

const appendPage = (rows, page) => {
  const loaded = new Set(rows.map((row) => row.requestUid));
  return [...rows, ...page.filter((row) => !loaded.has(row.requestUid))];
};

const useStoredEntries = ({ view, workspaceUid, collectionUid, itemUid, live = false, enabled = true }) => {
  const query = useMemo(
    () => ({ view, uids: { workspaceUid, collectionUid, itemUid } }),
    [view, workspaceUid, collectionUid, itemUid]
  );
  const [listed, setListed] = useState({ query: null, rows: undefined, hasMore: false });
  const subscription = useRef(null);
  const isLoadingMore = useRef(false);

  const readPage = useCallback(
    (offset) => listStoredEntries(query.view, query.uids, { offset, limit: PAGE_LENGTH }),
    [query]
  );

  useEffect(() => {
    if (!enabled) return;
    const firstPage = subscribeToStore(
      () => readPage(0),
      (page) => setListed({ query, rows: page, hasMore: page.length === PAGE_LENGTH }),
      { live }
    );
    subscription.current = firstPage;
    return () => {
      firstPage.stop();
      subscription.current = null;
    };
  }, [readPage, query, live, enabled]);

  const current = listed.query === query ? listed : NOT_LISTED;

  const reload = useCallback(() => subscription.current?.reload(), []);

  const loadMore = useCallback(() => {
    if (!current.hasMore || isLoadingMore.current) return;
    isLoadingMore.current = true;
    readPage(current.rows.length)
      .then((page) => setListed((latest) => (latest.query === query
        ? { query, rows: appendPage(latest.rows, page), hasMore: page.length === PAGE_LENGTH }
        : latest)))
      .catch((error) => console.error('Failed to read stored entries', error))
      .finally(() => (isLoadingMore.current = false));
  }, [current, readPage, query]);

  return { rows: current.rows, loadMore, reload };
};

export default useStoredEntries;
