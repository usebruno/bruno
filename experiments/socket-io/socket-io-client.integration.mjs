import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { EventEmitter, once } from 'node:events';
import { Server } from 'socket.io';
import { io } from 'socket.io-client';
import { SocketIoClient } from './socket-io-client.mjs';

const setup = async (t) => {
  const httpServer = createServer();
  const server = new Server(httpServer, { path: '/bruno-socket' });
  const namespace = server.of('/chat');
  namespace.use((socket, next) => {
    if (socket.handshake.auth.token !== 'test-token') return next(new Error('unauthorized'));
    next();
  });
  namespace.on('connection', (socket) => {
    socket.on('echo', (...args) => socket.emit('reply', ...args));
    socket.on('ack', (value, reply) => reply(value, false, 0));
    socket.on('no-ack', () => {});
  });
  const events = new EventEmitter();
  const client = new SocketIoClient(io, (event) => events.emit(`socket:${event.type}`, event));
  t.after(async () => {
    client.disconnectCollection('collection');
    await new Promise((resolve) => server.close(resolve));
  });
  httpServer.listen(0, '127.0.0.1');
  await once(httpServer, 'listening');
  const request = {
    collectionUid: 'collection',
    requestId: 'request',
    url: `http://127.0.0.1:${httpServer.address().port}/chat`
  };
  const waitFor = async (type) => {
    const [event] = await once(events, `socket:${type}`, { signal: AbortSignal.timeout(5000) });
    return event;
  };
  const options = { path: '/bruno-socket', auth: { token: 'test-token' }, timeout: 2000 };
  return { client, request, waitFor, options };
};

for (const transport of ['polling', 'websocket']) {
  test(`real Socket.IO ${transport}: namespace, custom path, auth and binary events`, { timeout: 15000 }, async (t) => {
    const { client, request, waitFor, options } = await setup(t);
    const connected = waitFor('connected');
    client.connect({ ...request, options: { ...options, transports: [transport] } });
    assert.equal((await connected).requestId, request.requestId);

    const args = [0, false, '', null, { text: 'hello' }, Buffer.from([0, 255, 1])];
    const incoming = waitFor('incoming');
    client.send({ ...request, event: 'echo', args });
    const reply = await incoming;
    assert.equal(reply.event, 'reply');
    assert.deepEqual(reply.args, args);

    const disconnected = waitFor('disconnected');
    client.disconnect(request.collectionUid, request.requestId);
    assert.equal((await disconnected).reason, 'client disconnect');
  });
}

test('real Socket.IO: rejects invalid namespace credentials and allows a retry', { timeout: 15000 }, async (t) => {
  const { client, request, waitFor, options } = await setup(t);
  const rejected = waitFor('error');
  client.connect({ ...request, options: { ...options, auth: { token: 'invalid' } } });
  assert.equal((await rejected).message, 'unauthorized');
  const connected = waitFor('connected');
  client.connect({ ...request, options });
  assert.equal((await connected).type, 'connected');
});

test('real Socket.IO: acknowledgement arguments and timeout', { timeout: 15000 }, async (t) => {
  const { client, request, waitFor, options } = await setup(t);
  const connected = waitFor('connected');
  client.connect({ ...request, options });
  await connected;
  assert.deepEqual(await client.sendWithAck({ ...request, event: 'ack', args: ['hello'] }), ['hello', false, 0]);
  await assert.rejects(client.sendWithAck({ ...request, event: 'no-ack', timeout: 100 }), /timed out/);
});
