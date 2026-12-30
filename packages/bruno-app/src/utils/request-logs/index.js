export const REQUEST_LOGS_CHANGED = 'main:request-logs-changed';

export const listTimelineEntries = ({ collectionUid, itemUid }, { offset, limit }) => {
  return window.ipcRenderer.invoke('datastore:timeline_entries:list_timeline_entries', { collection_uid: collectionUid, item_uid: itemUid, offset, limit });
};

export const getTimelineEntry = ({ collectionUid, itemUid }, requestUid) => {
  return window.ipcRenderer.invoke('datastore:timeline_entries:get_timeline_entry', { collection_uid: collectionUid, item_uid: itemUid, request_uid: requestUid });
};

export const clearTimelineEntries = ({ collectionUid, itemUid }) => {
  return window.ipcRenderer.invoke('datastore:timeline_entries:delete_item_timeline_entries', { collection_uid: collectionUid, item_uid: itemUid });
};

export const listNetworkEntries = ({ methods, offset, limit }) => {
  return window.ipcRenderer.invoke('datastore:network_entries:list_network_entries', { methods, offset, limit });
};

export const getNetworkEntry = ({ methods }, requestUid) => {
  return window.ipcRenderer.invoke('datastore:network_entries:get_network_entry', { methods, request_uid: requestUid });
};

export const countNetworkEntriesByMethod = () => {
  return window.ipcRenderer.invoke('datastore:network_entries:count_network_entries_by_method');
};

export const clearNetworkEntries = () => {
  return window.ipcRenderer.invoke('datastore:network_entries:delete_all_network_entries');
};

export const clearRunnerEntries = (collectionUid) => {
  return window.ipcRenderer.invoke('datastore:runner_entries:delete_collection_runner_entries', { collection_uid: collectionUid });
};

export const getRequestLog = (requestUid, { maxPreviewSizeMB } = {}) => {
  return window.ipcRenderer.invoke('datastore:request_logs:get_request_log', { request_uid: requestUid, max_preview_size_mb: maxPreviewSizeMB });
};

// The longest page bruno-electron's ipc/sqlite.js (MAX_PAGE_LENGTH) accepts.
export const REQUEST_LOGS_PAGE_LENGTH = 200;

const toRunParams = ({ workspaceUid, collectionUid, iterationIndex }) => ({
  workspace_uid: workspaceUid,
  collection_uid: collectionUid,
  iteration_index: iterationIndex
});

export const listRunnerEntries = async (run, pageLength) => {
  const rows = [];
  for (let offset = 0; ; offset += pageLength) {
    const page = await window.ipcRenderer.invoke('datastore:runner_entries:list_runner_entries', { ...toRunParams(run), offset, limit: pageLength });
    rows.push(...page);
    if (page.length < pageLength) return rows;
  }
};

export const getRunnerEntry = (run, requestUid) => {
  return window.ipcRenderer.invoke('datastore:runner_entries:get_runner_entry', { ...toRunParams(run), request_uid: requestUid });
};

export const getRequestLogSummary = (requestUid) => {
  return window.ipcRenderer.invoke('datastore:request_logs:get_request_log_summary', { request_uid: requestUid });
};

export const withStoredResults = (item, stored) => ({
  ...item,
  testResults: stored?.tests ?? item.testResults,
  assertionResults: stored?.assertions ?? item.assertionResults
});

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
      .catch((error) => console.error('Failed to read stored request logs', error))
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

export const subscribeToStore = (read, onResult, { live, shouldRead }) => {
  const reader = createCoalescedReader(read, onResult);
  reader.run();
  const onChange = (change) => (!shouldRead || shouldRead(change)) && reader.run();
  const stopListening = live ? window.ipcRenderer.on(REQUEST_LOGS_CHANGED, onChange) : null;
  return {
    reload: reader.run,
    stop: () => {
      reader.stop();
      if (stopListening) stopListening();
    }
  };
};
