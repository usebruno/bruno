// Socket.IO uses named events and an Engine.IO handshake, not raw WebSocket frames.
// The factory is injected so lifecycle behavior can be tested independently of the transport.
export class SocketIoClient {
  #connections = new Map();

  constructor(createSocket, onEvent) {
    this.createSocket = createSocket;
    this.onEvent = onEvent;
  }

  #key(collectionUid, requestId) {
    return JSON.stringify([collectionUid, requestId]);
  }

  connect({ collectionUid, requestId, url, options = {} }) {
    const key = this.#key(collectionUid, requestId);
    if (this.#connections.has(key)) return;

    const socket = this.createSocket(url, { ...options, autoConnect: false, reconnection: false, forceNew: true });
    const entry = { socket, dispose: null };
    const publish = (type, data = {}) => {
      if (this.#connections.get(key) === entry) {
        this.onEvent({ type, collectionUid, requestId, ...data });
      }
    };
    const onConnect = () => publish('connected');
    const onMessage = (event, ...args) => {
      // The final argument may be a protocol callback, which cannot cross Electron IPC.
      const expectsAck = typeof args.at(-1) === 'function';
      if (expectsAck) args.pop();
      publish('incoming', { event, args, expectsAck });
    };
    const finish = (type, data) => {
      if (this.#connections.get(key) !== entry) return;
      this.#connections.delete(key);
      entry.dispose();
      this.onEvent({ type, collectionUid, requestId, ...data });
    };
    const onError = (error) => finish('error', { message: error.message });
    const onDisconnect = (reason) => finish('disconnected', { reason });
    entry.dispose = () => {
      socket.off('connect', onConnect);
      socket.off('connect_error', onError);
      socket.off('disconnect', onDisconnect);
      socket.offAny(onMessage);
      socket.disconnect();
    };
    this.#connections.set(key, entry);
    socket.on('connect', onConnect);
    socket.on('connect_error', onError);
    socket.on('disconnect', onDisconnect);
    socket.onAny(onMessage);
    try {
      publish('connecting');
      if (this.#connections.get(key) === entry) socket.connect();
    } catch (error) {
      finish('error', { message: error.message });
      throw error;
    }
  }

  #getSendEntry(collectionUid, requestId, event, args) {
    const entry = this.#connections.get(this.#key(collectionUid, requestId));
    if (!entry?.socket.connected) throw new Error('Socket.IO connection is not open');
    if (typeof event !== 'string' || !event.trim()) throw new Error('Socket.IO event name is required');
    if (!Array.isArray(args)) throw new Error('Socket.IO event arguments must be an array');
    return entry;
  }

  send({ collectionUid, requestId, event, args = [] }) {
    const entry = this.#getSendEntry(collectionUid, requestId, event, args);
    entry.socket.emit(event, ...args);
    this.onEvent({ type: 'outgoing', collectionUid, requestId, event, args });
  }

  async sendWithAck({ collectionUid, requestId, event, args = [], timeout = 5000 }) {
    const entry = this.#getSendEntry(collectionUid, requestId, event, args);
    if (!Number.isInteger(timeout) || timeout < 1 || timeout > 2147483647) {
      throw new Error('Socket.IO acknowledgement timeout must be a positive timer interval');
    }
    const key = this.#key(collectionUid, requestId);
    return new Promise((resolve, reject) => {
      entry.socket.timeout(timeout).emit(event, ...args, (error, ...ackArgs) => {
        if (error) return reject(error);
        if (this.#connections.get(key) !== entry) {
          return reject(new Error('Socket.IO connection closed before acknowledgement'));
        }
        resolve(ackArgs);
      });
      this.onEvent({ type: 'outgoing', collectionUid, requestId, event, args });
    });
  }

  disconnect(collectionUid, requestId) {
    const key = this.#key(collectionUid, requestId);
    const entry = this.#connections.get(key);
    if (!entry) return;
    this.#connections.delete(key);
    entry.dispose();
    this.onEvent({ type: 'disconnected', collectionUid, requestId, reason: 'client disconnect' });
  }

  disconnectCollection(collectionUid) {
    for (const key of [...this.#connections.keys()]) {
      const [owner, requestId] = JSON.parse(key);
      if (owner === collectionUid) this.disconnect(owner, requestId);
    }
  }
}
