import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { readNativeDraft, createNativeDraftActions } from './demo-native.mjs';

const require = createRequire(import.meta.url);
const { stringifySocketIoBru, stringifySocketIoYml } = require('../../packages/bruno-filestore/dist/cjs/index.js');
const draft = { type: 'socketio-request', name: 'Chat', seq: 1, request: { url: 'http://127.0.0.1:3000/chat', path: '/socket.io', transport: 'websocket', events: [{ event: 'echo', args: [false, 0, null], acknowledgement: true, timeout: 5000 }] } };

test('imports both native formats through the same file reader used by the desktop', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'socket-io-import-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  for (const [extension, stringify] of [['bru', stringifySocketIoBru], ['yml', stringifySocketIoYml], ['yaml', stringifySocketIoYml]]) {
    const file = join(root, 'request.' + extension);
    await writeFile(file, stringify(draft));
    assert.deepEqual(await readNativeDraft(file), draft);
  }
});

test('uses explicit file selection and handles cancellation, invalid content and size', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'socket-io-import-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const file = join(root, 'request.bru');
  await writeFile(file, stringifySocketIoBru(draft));
  const actions = createNativeDraftActions({ window: {}, dialog: { showOpenDialog: async () => ({ canceled: false, filePaths: [file] }) } });
  assert.deepEqual(await actions.load(), draft);
  assert.equal(await createNativeDraftActions({ window: {}, dialog: { showOpenDialog: async () => ({ canceled: true }) } }).load(), null);
  await assert.rejects(readNativeDraft(join(root, 'invalid.txt')), /Choose/);
  await writeFile(file, 'x'.repeat(256 * 1024 + 1));
  await assert.rejects(readNativeDraft(file), /oversized/);
  await writeFile(file, 'meta {\n  name: HTTP\n  type: http\n}\n');
  await assert.rejects(readNativeDraft(file), /Not a Socket.IO/);
});
