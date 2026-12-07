import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { SocketIoClient } from './socket-io-client.mjs';

class FakeSocket extends EventEmitter {
  connected = false;
  listenersAny = new Set();
  sent = [];
  pendingAcks = [];
  timeout(ms) {
    return { emit: (event, ...args) => {
      const callback = args.pop();
      this.sent.push([event, ...args]);
      this.pendingAcks.push({ ms, callback });
    } };
  }
  onAny(fn) { this.listenersAny.add(fn); }
  offAny(fn) { this.listenersAny.delete(fn); }
  connect() { this.connected = true; super.emit('connect'); }
  disconnect() { this.connected = false; super.emit('disconnect', 'client disconnect'); }
  emit(event, ...args) { this.sent.push([event, ...args]); }
  receive(event, ...args) { for (const fn of this.listenersAny) fn(event, ...args); }
  serverDisconnect() { this.connected = false; super.emit('disconnect', 'transport close'); }
  fail() { this.connected = false; super.emit('connect_error', new Error('connection failed')); }
}

const setup = () => {
  const sockets = [];
  const events = [];
  const client = new SocketIoClient((url, options) => {
    const socket = new FakeSocket();
    sockets.push({ socket, url, options });
    return socket;
  }, (event) => events.push(event));
  const request = { collectionUid: 'collection', requestId: 'request', url: 'http://localhost:3000/chat' };
  return { client, sockets, events, request };
};

test('connects to the specified namespace using explicit lifecycle options and prevents duplicate sockets', () => {
  const { client, sockets, events, request } = setup();
  client.connect({ ...request, options: { path: '/custom', reconnection: true } });
  client.connect(request);
  assert.equal(sockets.length, 1);
  assert.equal(sockets[0].url, request.url);
  assert.deepEqual(sockets[0].options, { path: '/custom', reconnection: false, autoConnect: false, forceNew: true });
  assert.deepEqual(events.map(e => e.type), ['connecting', 'connected']);
});

test('preserves named incoming and outgoing events and all argument values', () => {
  const { client, sockets, events, request } = setup();
  client.connect(request);
  client.send({ ...request, event: 'chat', args: [0, false, '', null, { a: 1 }] });
  sockets[0].socket.receive('reply', 'ok', 42);
  assert.deepEqual(sockets[0].socket.sent, [['chat', 0, false, '', null, { a: 1 }]]);
  assert.deepEqual(events.at(-1).args, ['ok', 42]);
  assert.equal(events.at(-1).event, 'reply');
});

test('rejects sends without an open connection or valid event arguments', () => {
  const { client, request } = setup();
  assert.throws(() => client.send({ ...request, event: 'chat' }), /not open/);
  client.connect(request);
  assert.throws(() => client.send({ ...request, event: ' ' }), /name is required/);
  assert.throws(() => client.send({ ...request, event: 'chat', args: {} }), /must be an array/);
});

test('disconnects once, ignores stale events, and permits a replacement connection', () => {
  const { client, sockets, events, request } = setup();
  client.connect(request);
  client.disconnect(request.collectionUid, request.requestId);
  client.disconnect(request.collectionUid, request.requestId);
  sockets[0].socket.receive('stale', 1);
  assert.equal(events.filter(e => e.type === 'disconnected').length, 1);
  assert.equal(events.filter(e => e.type === 'incoming').length, 0);
  assert.equal(sockets[0].socket.listenerCount('connect'), 0);
  client.connect(request);
  assert.equal(sockets.length, 2);
});

test('removes failed and server-disconnected connections and allows retry', () => {
  const { client, sockets, events, request } = setup();
  client.connect(request);
  sockets[0].socket.fail();
  assert.equal(events.at(-1).type, 'error');
  client.connect(request);
  sockets[1].socket.serverDisconnect();
  assert.equal(events.at(-1).reason, 'transport close');
  client.connect(request);
  assert.equal(sockets.length, 3);
});

test('collection cleanup is isolated even when request IDs are identical', () => {
  const { client, sockets, request } = setup();
  client.connect(request);
  client.connect({ ...request, collectionUid: 'other' });
  client.disconnectCollection(request.collectionUid);
  assert.equal(sockets[0].socket.connected, false);
  assert.equal(sockets[1].socket.connected, true);
  client.send({ ...request, collectionUid: 'other', event: 'chat' });
});

test('can cancel a connection from the connecting event without opening an orphan socket', () => {
  const socket = new FakeSocket();
  const events = [];
  const client = new SocketIoClient(() => socket, (event) => {
    events.push(event.type);
    if (event.type === 'connecting') client.disconnect(event.collectionUid, event.requestId);
  });
  client.connect({ collectionUid: 'c', requestId: 'r', url: 'http://localhost:3000' });
  assert.equal(socket.connected, false);
  assert.deepEqual(events, ['connecting', 'disconnected']);
});

test('can retry synchronously from a connection error event without leaking the old socket', () => {
  const sockets = [];
  const request = { collectionUid: 'c', requestId: 'r', url: 'http://localhost:3000' };
  const client = new SocketIoClient(() => {
    const socket = new FakeSocket();
    sockets.push(socket);
    return socket;
  }, (event) => {
    if (event.type === 'error') client.connect(request);
  });
  client.connect(request);
  sockets[0].fail();
  assert.equal(sockets.length, 2);
  assert.equal(sockets[0].listenerCount('connect'), 0);
  assert.equal(sockets[1].connected, true);
});

test('preserves all acknowledgement arguments and forwards the configured timeout', async () => {
  const { client, sockets, request } = setup();
  client.connect(request);
  const result = client.sendWithAck({ ...request, event: 'echo', args: [false, 0], timeout: 125 });
  const { ms, callback } = sockets[0].socket.pendingAcks[0];
  assert.equal(ms, 125);
  assert.deepEqual(sockets[0].socket.sent, [['echo', false, 0]]);
  callback(null, false, 0, null, { ok: true });
  assert.deepEqual(await result, [false, 0, null, { ok: true }]);
});

test('rejects acknowledgement errors and invalid timeouts', async () => {
  const { client, sockets, request } = setup();
  client.connect(request);
  await assert.rejects(client.sendWithAck({ ...request, event: 'echo', timeout: 0 }), /positive timer interval/);
  const result = client.sendWithAck({ ...request, event: 'echo' });
  sockets[0].socket.pendingAcks[0].callback(new Error('operation has timed out'));
  await assert.rejects(result, /timed out/);
});

test('does not accept an acknowledgement from a replaced connection', async () => {
  const { client, sockets, request } = setup();
  client.connect(request);
  const result = client.sendWithAck({ ...request, event: 'echo' });
  client.disconnect(request.collectionUid, request.requestId);
  client.connect(request);
  sockets[0].socket.pendingAcks[0].callback(null, 'stale');
  await assert.rejects(result, /closed before acknowledgement/);
});

test('does not expose incoming acknowledgement callbacks in event data', () => {
  const { client, sockets, events, request } = setup();
  client.connect(request);
  sockets[0].socket.receive('server-event', 'payload', () => {});
  assert.equal(events.at(-1).expectsAck, true);
  assert.deepEqual(events.at(-1).args, ['payload']);
  assert.doesNotThrow(() => structuredClone(events.at(-1)));
});
