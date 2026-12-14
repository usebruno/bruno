export const REQUEST_EXCHANGES_CHANGED = 'main:request-exchanges-changed';

const VIEWS = {
  timeline: {
    listChannel: 'datastore:single_request_entries:list_timeline_single_request_entries',
    clearChannel: 'datastore:single_request_entries:clear_timeline_single_request_entries',
    scope: ({ collectionUid, itemUid }) => ({ collection_uid: collectionUid, item_uid: itemUid })
  },
  network: {
    listChannel: 'datastore:single_request_entries:list_network_single_request_entries',
    clearChannel: 'datastore:single_request_entries:clear_network_single_request_entries',
    scope: ({ workspaceUid }) => ({ workspace_uid: workspaceUid })
  }
};

export const listStoredEntries = (view, uids, { offset, limit }) => {
  const { listChannel, scope } = VIEWS[view];
  return window.ipcRenderer.invoke(listChannel, { ...scope(uids), offset, limit });
};

export const clearStoredEntries = (view, uids) => {
  const { clearChannel, scope } = VIEWS[view];
  return window.ipcRenderer.invoke(clearChannel, scope(uids));
};

export const getStoredExchange = (requestUid) => {
  return window.ipcRenderer.invoke('datastore:request_exchanges:get_request_exchange', { request_uid: requestUid });
};

export const createCoalescedReader = (read, onResult) => {
  let active = true;
  let isReading = false;
  let isStale = false;
  const run = () => {
    if (!active) return;
    if (isReading) {
      isStale = true;
      return;
    }
    isReading = true;
    read()
      .then((result) => active && onResult(result))
      .catch((error) => console.error('Failed to read stored request exchanges', error))
      .finally(() => {
        isReading = false;
        if (isStale) {
          isStale = false;
          run();
        }
      });
  };
  return { run, stop: () => (active = false) };
};

export const subscribeToStore = (read, onResult, { live }) => {
  const reader = createCoalescedReader(read, onResult);
  reader.run();
  const stopListening = live ? window.ipcRenderer.on(REQUEST_EXCHANGES_CHANGED, reader.run) : null;
  return {
    reload: reader.run,
    stop: () => {
      reader.stop();
      if (stopListening) stopListening();
    }
  };
};
