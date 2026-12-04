export const requestAppearsInNetwork = (entry, generation) =>
  entry.type === 'request' && (entry.networkGeneration ?? 0) === generation;

export const deleteStoredRequests = async (ids) => {
  for (let index = 0; index < ids.length; index += 100) {
    try {
      await window.ipcRenderer.invoke('datastore:request_history:delete_request_history', { ids: ids.slice(index, index + 100) });
    } catch (error) {
      console.warn('Could not remove stored request history', error);
    }
  }
};
