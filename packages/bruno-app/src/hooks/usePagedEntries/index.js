import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { REQUEST_LOGS_CHANGED } from 'utils/request-logs';

const appendPage = (rows, page) => {
  const loaded = new Set(rows.map((row) => row.requestUid));
  return [...rows, ...page.filter((row) => !loaded.has(row.requestUid))];
};

const isNewerThan = (row, other) => row.createdAt > other.createdAt || (row.createdAt === other.createdAt && row.entryId > other.entryId);

const placeRow = (rows, row, hasMore) => {
  const index = rows.findIndex((current) => current.requestUid === row.requestUid);
  if (index !== -1) return rows.map((current, position) => (position === index ? row : current));
  const olderIndex = rows.findIndex((current) => isNewerThan(row, current));
  if (olderIndex === -1) return hasMore ? rows : [...rows, row];
  return [...rows.slice(0, olderIndex), row, ...rows.slice(olderIndex)];
};

const isSameTask = (task, other) => task.type === other.type && task.requestUid === other.requestUid && task.source === other.source;

const createTaskQueue = (run) => {
  const waiting = [];
  let isRunning = false;

  const drain = async () => {
    isRunning = true;
    while (waiting.length > 0) {
      const task = waiting.shift();
      await run(task).catch((error) => console.error('Failed to read stored entries', error));
    }
    isRunning = false;
  };

  return (task) => {
    if (waiting.some((other) => isSameTask(other, task))) return;
    waiting.push(task);
    if (!isRunning) drain();
  };
};

const NO_PAGE = { source: null, rows: undefined, hasMore: false };

const usePagedEntries = ({ list, get, enabled, pageLength }) => {
  const [page, setPage] = useState(NO_PAGE);
  const shown = useRef(page);

  const [addTask] = useState(() => {
    const show = (next) => {
      shown.current = next;
      setPage(next);
    };

    return createTaskQueue(async ({ type, source, requestUid }) => {
      const current = shown.current;
      const isListed = current.source === source;
      switch (type === 'get' && !isListed ? 'list' : type) {
        case 'list': {
          const rows = await source.list({ offset: 0, limit: source.pageLength });
          show({ source, rows, hasMore: rows.length === source.pageLength });
          break;
        }
        case 'get': {
          const row = await source.get(requestUid);
          const latest = shown.current;
          if (row && latest.source === source) show({ ...latest, rows: placeRow(latest.rows, row, latest.hasMore) });
          break;
        }
        case 'more': {
          if (!isListed || !current.hasMore) break;
          const rows = await source.list({ offset: current.rows.length, limit: source.pageLength });
          const latest = shown.current;
          if (latest.source === source) show({ source, rows: appendPage(latest.rows, rows), hasMore: rows.length === source.pageLength });
          break;
        }
      }
    });
  });

  const source = useMemo(() => ({ list, get, pageLength }), [list, get, pageLength]);

  useEffect(() => {
    if (!enabled) return;
    addTask({ type: 'list', source });
    return window.ipcRenderer.on(REQUEST_LOGS_CHANGED, (change) => {
      addTask(change?.requestUid ? { type: 'get', source, requestUid: change.requestUid } : { type: 'list', source });
    });
  }, [enabled, source, addTask]);

  const loadMore = useCallback(() => addTask({ type: 'more', source }), [addTask, source]);

  const listed = enabled && page.source === source ? page : NO_PAGE;

  return { rows: listed.rows, hasMore: listed.hasMore, loadMore };
};

export default usePagedEntries;
