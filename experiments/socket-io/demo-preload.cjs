const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('socketDemo', {
  connect: (config) => ipcRenderer.invoke('socket-demo:connect', config),
  send: (message) => ipcRenderer.invoke('socket-demo:send', message),
  disconnect: () => ipcRenderer.invoke('socket-demo:disconnect'),
  onEvent: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('socket-demo:event', listener);
    return () => ipcRenderer.removeListener('socket-demo:event', listener);
  }
});
