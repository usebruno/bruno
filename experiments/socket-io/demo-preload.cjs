const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('socketDemo', {
  connect: (config) => ipcRenderer.invoke('socket-demo:connect', config),
  send: (message) => ipcRenderer.invoke('socket-demo:send', message),
  disconnect: () => ipcRenderer.invoke('socket-demo:disconnect'),
  saveProfile: (config) => ipcRenderer.invoke('socket-demo:save-profile', config),
  loadProfile: () => ipcRenderer.invoke('socket-demo:load-profile'),
  importDraft: () => ipcRenderer.invoke('socket-demo:import-draft'),
  onEvent: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('socket-demo:event', listener);
    return () => ipcRenderer.removeListener('socket-demo:event', listener);
  }
});
