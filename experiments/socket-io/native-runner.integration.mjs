import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { Server } from 'socket.io';
import { runNativeDraft } from './native-runner.mjs';

const require = createRequire(import.meta.url);
const { stringifySocketIoBru, stringifySocketIoYml } = require('../../packages/bruno-filestore/dist/cjs/index.js');

const setup = async (t) => {
  const httpServer = createServer();
  const server = new Server(httpServer, { path: '/bruno-engine' });
  const namespace = server.of('/chat');
  namespace.use((socket, next) => {
    if (socket.handshake.auth.token !== 'test-token') return next(new Error('unauthorized'));
    next();
  });
  namespace.on('connection', (socket) => {
    socket.on('echo', (...args) => {
      const ack = args.pop();
      ack(...args);
    });
    socket.on('no-ack', () => {});
  });
  t.after(() => new Promise(resolve => server.close(resolve)));
  httpServer.listen(0, '127.0.0.1');
  await once(httpServer, 'listening');
  const item = {
    type: 'socketio-request',
    name: 'Native chat',
    seq: 1,
    request: {
      url: `http://127.0.0.1:${httpServer.address().port}/chat`,
      path: '/bruno-engine',
      transport: 'websocket',
      events: [{ event: 'echo', args: [false, 0, null, '', 'line\nline', { a: [1, 2] }], acknowledgement: true, timeout: 1000 }]
    }
  };
  return item;
};

for (const [format, stringify] of [['bru', stringifySocketIoBru], ['yml', stringifySocketIoYml]]) {
  test(`native ${format} draft drives a real Socket.IO exchange`, { timeout: 15000 }, async (t) => {
    const item = await setup(t);
    const notifications = [];
    const result = await runNativeDraft({ format, content: stringify(item), auth: { token: 'test-token' }, onEvent: event => notifications.push(event.type) });
    assert.deepEqual(result, { name: item.name, results: [{ event: 'echo', acknowledgement: item.request.events[0].args }] });
    assert.deepEqual(notifications, ['connecting', 'connected', 'outgoing', 'disconnected']);
  });
}

test('rejects invalid auth, acknowledgement timeout and nonlocal destinations', { timeout: 15000 }, async (t) => {
  const item = await setup(t);
  await assert.rejects(runNativeDraft({ format: 'bru', content: stringifySocketIoBru(item) }), /aborted|unauthorized/i);
  item.request.events = [{ event: 'no-ack', args: [], acknowledgement: true, timeout: 100 }];
  await assert.rejects(runNativeDraft({ format: 'yml', content: stringifySocketIoYml(item), auth: { token: 'test-token' } }), /timed out/i);
  item.request.url = 'https://example.com/chat';
  await assert.rejects(runNativeDraft({ format: 'yml', content: stringifySocketIoYml(item) }), /loopback/);
});
