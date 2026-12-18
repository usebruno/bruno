import { createRequire } from 'node:module';
import { EventEmitter, once } from 'node:events';
import { io } from 'socket.io-client';
import { SocketIoClient } from './socket-io-client.mjs';
import { connectionOptions } from './demo-ipc.mjs';

const require = createRequire(import.meta.url);
const { parseSocketIoBru, parseSocketIoYml } = require('../../packages/bruno-filestore/dist/cjs/index.js');

const scope = { collectionUid: 'native-format-demo', requestId: 'request' };

export const runNativeDraft = async ({ content, format, auth = {}, onEvent = () => {}, timeout = 15000 }) => {
  if (!Number.isInteger(timeout) || timeout < 1 || timeout > 60000) throw new Error('Invalid draft run timeout');
  if (format !== 'bru' && format !== 'yml') throw new Error('Unsupported Socket.IO draft format');
  const item = format === 'bru' ? parseSocketIoBru(content) : parseSocketIoYml(content);
  // Keep the same local-only policy as the standalone desktop prototype.
  // Variable interpolation is deliberately unavailable here.
  const config = connectionOptions({ ...item.request, auth });
  const notifications = new EventEmitter();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('Socket.IO draft run timed out')), timeout);
  const client = new SocketIoClient(io, (event) => {
    onEvent(event);
    if (event.type === 'error') controller.abort(new Error(event.message));
    if (event.type === 'disconnected') controller.abort(new Error('Socket.IO draft disconnected'));
    notifications.emit(event.type === 'connected' ? 'ready' : 'activity', event);
  });
  const deadline = Date.now() + timeout;
  const results = [];
  try {
    const ready = once(notifications, 'ready', { signal: controller.signal });
    // Attach a rejection handler before connect, which may throw synchronously.
    ready.catch(() => {});
    client.connect({ ...config, ...scope });
    await ready;
    for (const event of item.request.events) {
      controller.signal.throwIfAborted();
      const message = { ...scope, ...event };
      if (event.acknowledgement) {
        const ack = await client.sendWithAck({ ...message, timeout: Math.min(event.timeout, Math.max(1, deadline - Date.now())) });
        controller.signal.throwIfAborted();
        results.push({ event: event.event, acknowledgement: ack });
      } else {
        client.send(message);
        results.push({ event: event.event });
      }
    }
    return { name: item.name, results };
  } finally {
    clearTimeout(timer);
    client.disconnectCollection(scope.collectionUid);
  }
};
