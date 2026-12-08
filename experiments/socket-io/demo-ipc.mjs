export const channels = Object.freeze({
  connect: 'socket-demo:connect',
  send: 'socket-demo:send',
  disconnect: 'socket-demo:disconnect',
  event: 'socket-demo:event',
  save: 'socket-demo:save-profile',
  load: 'socket-demo:load-profile',
  importDraft: 'socket-demo:import-draft'
});

const scope = { collectionUid: 'demo', requestId: 'request' };

// Limit the experimental desktop client to local servers; production policy is undecided.
export const connectionOptions = ({ url, path = '/socket.io', transport = 'websocket', auth = {} }) => {
  const target = new URL(url);
  if (!['http:', 'https:'].includes(target.protocol) || !['127.0.0.1', '[::1]'].includes(target.hostname)
    || target.username || target.password || target.hash) {
    throw new Error('Use an HTTP(S) loopback URL without embedded credentials or fragments');
  }
  if (typeof path !== 'string' || !path.startsWith('/') || path.includes('?') || path.includes('#')) {
    throw new Error('Socket.IO path must start with / and contain no query or fragment');
  }
  if (!['websocket', 'polling'].includes(transport)) throw new Error('Invalid transport');
  if (!auth || typeof auth !== 'object' || Array.isArray(auth)) throw new Error('Auth must be a JSON object');
  return { ...scope, url: target.href, options: { path, transports: [transport], auth, timeout: 5000 } };
};

export const registerDemoIpc = ({ ipcMain, webContents, client, profiles, drafts }) => {
  const handlers = {
    [channels.connect]: (config) => client.connect(connectionOptions(config)),
    [channels.send]: ({ event, args, acknowledgement = false, timeout = 5000 }) => {
      const message = { ...scope, event, args };
      if (acknowledgement) return client.sendWithAck({ ...message, timeout });
      client.send(message);
      return null;
    },
    [channels.disconnect]: () => client.disconnect(scope.collectionUid, scope.requestId),
    ...(profiles ? { [channels.save]: (config) => profiles.save(config), [channels.load]: () => profiles.load() } : {}),
    ...(drafts ? { [channels.importDraft]: () => drafts.load() } : {})
  };
  for (const [channel, handler] of Object.entries(handlers)) {
    ipcMain.handle(channel, (event, payload) => {
      if (event.sender !== webContents || event.senderFrame !== webContents.mainFrame) {
        throw new Error('Unauthorized Socket.IO demo IPC sender');
      }
      return handler(payload);
    });
  }
  return () => {
    for (const channel of Object.keys(handlers)) ipcMain.removeHandler(channel);
    client.disconnectCollection(scope.collectionUid);
  };
};
