import { useLayoutEffect, useSyncExternalStore } from 'react';
import { doesFolderHaveItemsMatchSearchText } from 'utils/collections/search';
import { SIDEBAR_ROW_HEIGHT } from 'utils/common/constants';

const EXTRA_ROWS = 10;
const DEBOUNCE_MS = 300;

const getVisibleRows = () => Math.ceil(window.innerHeight / SIDEBAR_ROW_HEIGHT);

const mergeItems = (existing = [], incoming = []) => {
  const merged = [...existing];
  const indexByUid = new Map(existing.map((item, index) => [item.uid, index]));
  for (const item of incoming) {
    const index = indexByUid.get(item.uid);
    if (index === undefined) {
      merged.push(item);
    } else if (item.type === 'folder') {
      merged[index] = { ...merged[index], items: mergeItems(merged[index].items, item.items) };
    }
  }
  return merged;
};

const getEntryPath = (entry) => (entry.kind === 'ghost' ? entry.entry?.path : entry.collection?.pathname);

// Same readiness gate as the sidebar overlay: keep loading search trees until mount has items.
const needsSearchOverlay = (collection) => collection?.mountStatus !== 'mounted' || collection?.isLoading;

// Electron always merges these into brunoConfig.ignore on load; ignore them in the signature
// so a mount does not restart search and blank the overlay mid-click.
// Keep in sync with `defaultIgnores` in bruno-electron's collection-watcher.
const ALWAYS_IGNORED = new Set(['node_modules', '.git']);

const compareText = (a, b) => a.localeCompare(b);

const ignoreSignature = (ignore = {}) => Object.keys(ignore).sort(compareText)
  .map((root) => {
    const patterns = [...new Set([ignore[root] || []].flat())]
      .filter((pattern) => !ALWAYS_IGNORED.has(pattern))
      .sort(compareText);
    return patterns.length ? [root, ...patterns].join('\0') : '';
  })
  .filter(Boolean)
  .join('\n');

const findRootToLoad = ({ rows, range, roots, order, matches, requested }) => {
  const position = new Map(order.map((pathname, index) => [pathname, index]));
  const lastRowByRoot = new Map();
  rows.forEach((row, index) => {
    if (row.collectionPathname) lastRowByRoot.set(row.collectionPathname, index);
  });
  const edgeFor = (root) => {
    if (lastRowByRoot.has(root)) return lastRowByRoot.get(root);
    return rows.filter((row) => position.get(row.collectionPathname) < position.get(root)).length;
  };
  return roots.find((root) => {
    const matched = matches.get(root);
    if (!matched || (requested.get(root) || 0) >= matched.length) return false;
    const edge = edgeFor(root);
    return edge >= range.startIndex - EXTRA_ROWS && edge <= range.endIndex + EXTRA_ROWS;
  });
};

export const createSearchStore = () => {
  const listeners = new Set();
  const context = { roots: [], indexRoots: [], order: [], rows: [], ignore: {}, range: { startIndex: 0, endIndex: getVisibleRows() } };
  let snapshot = { query: '', itemsByRoot: new Map(), indexing: false, matchCount: null };
  let searchId = null;
  let nextSearchId = 0;
  let matches = new Map();
  let requested = new Map();
  // New ripgrep batches append unsorted; sort the unread tail once before the next window load.
  let unsortedTail = new Set();
  let loading = false;
  let recheck = false;
  let timer = null;
  let unsubscribeResults = null;

  const emit = () => listeners.forEach((listener) => listener());

  const loadVisible = async () => {
    const id = searchId;
    if (!id) return;
    if (loading) {
      recheck = true;
      return;
    }

    const root = findRootToLoad({ ...context, matches, requested });
    if (!root) return;

    loading = true;
    let loaded = false;
    let showsRows = false;
    try {
      const alreadyRequested = requested.get(root) || 0;
      let matched = matches.get(root);
      if (unsortedTail.has(root)) {
        matched = alreadyRequested
          ? [...matched.slice(0, alreadyRequested), ...matched.slice(alreadyRequested).sort(compareText)]
          : [...matched].sort(compareText);
        matches.set(root, matched);
        unsortedTail.delete(root);
      }
      const relativePaths = matched.slice(alreadyRequested, alreadyRequested + getVisibleRows() + EXTRA_ROWS);
      requested.set(root, alreadyRequested + relativePaths.length);

      const result = await window.ipcRenderer.invoke('renderer:search-window', { id, collectionPath: root, relativePaths });
      if (id === searchId && !result.stale) {
        const itemsByRoot = new Map(snapshot.itemsByRoot).set(root, mergeItems(snapshot.itemsByRoot.get(root), result.items));
        snapshot = { ...snapshot, itemsByRoot };
        loaded = true;
        showsRows = Boolean(doesFolderHaveItemsMatchSearchText({ items: result.items }, snapshot.query));
        emit();
      }
    } catch (error) {
      console.error('Failed to load search results', error);
    } finally {
      loading = false;
    }

    const again = recheck;
    recheck = false;
    if ((!loaded && again) || (loaded && !showsRows)) void loadVisible();
  };

  const applyResult = (message) => {
    if (message.type === 'status') {
      snapshot = { ...snapshot, indexing: Boolean(message.indexing), matchCount: message.matchCount ?? null };
      emit();
      return;
    }
    if (message.type !== 'batch' || !context.roots.includes(message.root)) return;
    const matched = matches.get(message.root);
    if (matched) matched.push(...message.paths);
    else matches.set(message.root, [...message.paths]);
    unsortedTail.add(message.root);
    void loadVisible();
  };

  const onResults = (message) => {
    if (message.id === searchId) applyResult(message);
  };

  const start = (query) => {
    matches = new Map();
    requested = new Map();
    unsortedTail = new Set();
    context.range = { startIndex: 0, endIndex: getVisibleRows() };
    snapshot = { query, itemsByRoot: new Map(), indexing: false, matchCount: null };

    if (!query || !context.indexRoots.length) {
      searchId = null;
      emit();
      window.ipcRenderer.invoke('renderer:search-cancel').catch((error) => console.error('Failed to cancel search', error));
      return;
    }

    const id = ++nextSearchId;
    searchId = id;
    emit();
    window.ipcRenderer.invoke('renderer:search-collections', {
      id,
      roots: context.indexRoots,
      query,
      ignore: context.ignore
    }).catch((error) => console.error('Failed to search collections', error));
  };

  return {
    context,
    getSnapshot: () => snapshot,
    subscribe: (listener) => {
      listeners.add(listener);
      if (!unsubscribeResults) unsubscribeResults = window.ipcRenderer.on('main:search-results', onResults);
      return () => {
        listeners.delete(listener);
        if (listeners.size) return;
        clearTimeout(timer);
        if (snapshot.query) start('');
        unsubscribeResults?.();
        unsubscribeResults = null;
      };
    },
    setQuery: (text) => {
      const query = text.trim();
      clearTimeout(timer);
      if (!query) {
        if (snapshot.query) start('');
        return;
      }
      timer = setTimeout(() => {
        if (query !== snapshot.query) start(query);
      }, DEBOUNCE_MS);
    },
    setContext: (next) => {
      const rootsChanged = next.indexRoots !== undefined && next.indexRoots.join('\0') !== context.indexRoots.join('\0');
      const rowsChanged = next.rows !== undefined && next.rows !== context.rows;
      const ignoreChanged = next.ignore !== undefined && ignoreSignature(next.ignore) !== ignoreSignature(context.ignore);
      Object.assign(context, next);
      if ((rootsChanged || ignoreChanged) && snapshot.query) start(snapshot.query);
      // Virtuoso's range callbacks run before the parent's effect, so they may have checked the previous rows
      else if (rowsChanged) void loadVisible();
    },
    onRangeChanged: (range) => {
      context.range = range;
      void loadVisible();
    }
  };
};

const store = createSearchStore();

const useCollectionsSearch = ({ sidebarEntries }) => {
  const roots = [];
  const indexRoots = [];
  const ignore = {};
  for (const entry of sidebarEntries) {
    if (entry.kind !== 'loaded') continue;
    const { pathname, brunoConfig } = entry.collection;
    if (needsSearchOverlay(entry.collection)) roots.push(pathname);
    if (!pathname) continue;
    indexRoots.push(pathname);
    if (Array.isArray(brunoConfig?.ignore)) ignore[pathname] = brunoConfig.ignore;
  }
  const order = sidebarEntries.map(getEntryPath);
  const { query, itemsByRoot, indexing, matchCount } = useSyncExternalStore(store.subscribe, store.getSnapshot);

  // Synced after commit so a discarded render never leaks its collections into the store
  useLayoutEffect(() => {
    store.setContext({ roots, indexRoots, order, ignore });
  });

  return {
    query,
    itemsByRoot,
    indexing,
    matchCount,
    setSearchContext: store.setContext,
    setQuery: store.setQuery,
    onRangeChanged: store.onRangeChanged
  };
};

export default useCollectionsSearch;
