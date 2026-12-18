import { test } from 'node:test';
import assert from 'node:assert/strict';
import { channels, connectionOptions, registerDemoIpc } from './demo-ipc.mjs';

test('normalizes local connection configuration without exposing arbitrary socket options', () => {
  assert.deepEqual(connectionOptions({
    url: 'http://127.0.0.1:3000/chat', path: '/custom', transport: 'polling',
    auth: { token: 'test-token' }, rejectUnauthorized: false
  }), {
    collectionUid: 'demo', requestId: 'request', url: 'http://127.0.0.1:3000/chat',
    options: { path: '/custom', transports: ['polling'], auth: { token: 'test-token' }, timeout: 5000 }
  });
});

test('rejects remote URLs, embedded credentials and malformed configuration', () => {
  for (const url of [
    'http://example.com', 'file:///tmp/file', 'http://user:pass@127.0.0.1:3000',
    'http://127.0.0.1:3000/chat#fragment'
  ]) assert.throws(() => connectionOptions({ url }), /loopback URL/);
  const url = 'http://127.0.0.1:3000/chat';
  assert.throws(() => connectionOptions({ url, path: 'relative' }), /path/);
  assert.throws(() => connectionOptions({ url, transport: 'invalid' }), /transport/);
  assert.throws(() => connectionOptions({ url, auth: [] }), /JSON object/);
});

test('allows only the owning window main frame and cleans up all handlers', async () => {
  const handlers = new Map();
  const ipcMain = {
    handle: (channel, callback) => handlers.set(channel, callback),
    removeHandler: (channel) => handlers.delete(channel)
  };
  const webContents = { mainFrame: {} };
  const calls = [];
  const client = {
    connect: (config) => calls.push(['connect', config]),
    send: (config) => calls.push(['send', config]),
    sendWithAck: async (config) => { calls.push(['ack', config]); return [false, 0]; },
    disconnect: (...args) => calls.push(['disconnect', ...args]),
    disconnectCollection: (...args) => calls.push(['cleanup', ...args])
  };
  const dispose = registerDemoIpc({ ipcMain, webContents, client });
  const valid = { sender: webContents, senderFrame: webContents.mainFrame };
  const config = { url: 'http://127.0.0.1:3000/chat' };
  assert.throws(() => handlers.get(channels.connect)({ sender: {}, senderFrame: {} }, config), /Unauthorized/);
  assert.throws(() => handlers.get(channels.connect)({ sender: webContents, senderFrame: {} }, config), /Unauthorized/);
  handlers.get(channels.connect)(valid, config);
  assert.equal(handlers.get(channels.send)(valid, { event: 'echo', args: [0] }), null);
  assert.deepEqual(await handlers.get(channels.send)(valid, { event: 'echo', args: [0], acknowledgement: true, timeout: 100 }), [false, 0]);
  handlers.get(channels.disconnect)(valid);
  dispose();
  assert.equal(handlers.size, 0);
  assert.deepEqual(calls.map(([name]) => name), ['connect', 'send', 'ack', 'disconnect', 'cleanup']);
  assert.deepEqual(calls.at(-1), ['cleanup', 'demo']);
});
