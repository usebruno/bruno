import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { REQUEST_LOGS_CHANGED } from 'utils/request-logs';

const appendPage = (rows, page) => {
  const loaded = new Set(rows.map((row) => row.requestUid));
  return [...rows, ...page.filter((row) => !loaded.has(row.requestUid))];
};

const placeRow = (rows, row, hasMore) => {
  const index = rows.findIndex((current) => current.requestUid === row.requestUid);
  if (index !== -1) return rows.map((current, position) => (position === index ? row : current));
  const olderIndex = rows.findIndex((current) => current.createdAt < row.createdAt);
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

const usePagedEntries = ({ list, get, enabled, pageLength }) => {
  const [page, setPage] = useState({ rows: undefined, hasMore: false });
  const shown = useRef(page);

  const [addTask] = useState(() => {
    const show = (next) => {
      shown.current = next;
      setPage(next);
    };

    return createTaskQueue(async ({ type, source, requestUid }) => {
      const current = shown.current;
      switch (type) {
        case 'list': {
          const rows = await source.list({ offset: 0, limit: source.pageLength });
          show({ rows, hasMore: rows.length === source.pageLength });
          break;
        }
        case 'get': {
          const row = await source.get(requestUid);
          if (row && shown.current.rows) show({ ...shown.current, rows: placeRow(shown.current.rows, row, shown.current.hasMore) });
          break;
        }
        case 'more': {
          if (!current.hasMore) break;
          const rows = await source.list({ offset: current.rows.length, limit: source.pageLength });
          show({ rows: appendPage(shown.current.rows, rows), hasMore: rows.length === source.pageLength });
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

  return { rows: enabled ? page.rows : undefined, hasMore: page.hasMore, loadMore };
};

export default usePagedEntries;
