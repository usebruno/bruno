import { useCallback, useEffect, useMemo, useState } from 'react';

const CACHES = {
  fileIndex: {
    sizeChannel: 'datastore:file-index:file_index_size',
    clearChannel: 'datastore:file-index:file_index_clear'
  },
  searchIndex: {
    sizeChannel: 'datastore:search-index:search_index_size',
    clearChannel: 'datastore:search-index:search_index_clear'
  }
};

const useCacheSize = (selected = {}) => {
  // join selected names so an inline `{ fileIndex: true }` object does not re-fetch every render
  const selectedKey = Object.keys(CACHES).filter((name) => selected[name]).join(',');
  const names = useMemo(() => (selectedKey ? selectedKey.split(',') : []), [selectedKey]);

  const [sizes, setSizes] = useState(() => Object.fromEntries(names.map((name) => [name, null])));

  const refresh = useCallback(() => {
    return Promise.all(names.map(async (name) => {
      const { sizeChannel } = CACHES[name];
      try {
        const bytes = await window.ipcRenderer.invoke(sizeChannel);
        return [name, bytes];
      } catch (error) {
        console.error(`Failed to read cache size (${sizeChannel})`, error);
        return [name, null];
      }
    })).then((entries) => {
      setSizes(Object.fromEntries(entries));
    });
  }, [names]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  return useMemo(() => Object.fromEntries(names.map((name) => [
    name,
    {
      bytes: sizes[name] ?? null,
      clear: async () => {
        await window.ipcRenderer.invoke(CACHES[name].clearChannel);
        await refresh();
      }
    }
  ])), [names, sizes, refresh]);
};

export default useCacheSize;
