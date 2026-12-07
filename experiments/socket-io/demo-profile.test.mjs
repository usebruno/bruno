import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseProfile, serializeProfile, createProfileActions } from './demo-profile.mjs';

const config = { url: 'http://127.0.0.1:3000/chat', path: '/custom', transport: 'polling' };
const profile = { version: 1, ...config };

test('round trips only allowed connection fields and omits authentication and payload', () => {
  const text = serializeProfile({ ...config, auth: { token: 'secret-token' }, args: ['secret-payload'], extra: true });
  assert.deepEqual(parseProfile(text), profile);
  assert.equal(text.includes('secret'), false);
  assert.equal(text.includes('extra'), false);
});

test('rejects unsupported versions, remote URLs, query parameters and oversized files', () => {
  assert.throws(() => parseProfile(JSON.stringify({ ...profile, version: 2 })), /Unsupported/);
  assert.throws(() => serializeProfile({ ...config, url: 'http://example.com' }), /loopback/);
  assert.throws(() => serializeProfile({ ...config, url: config.url + '?token=secret' }), /query parameters/);
  assert.throws(() => parseProfile(' '.repeat(16385)), /too large/);
});

test('saves and loads selected files and rejects invalid contents', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'bruno-socket-demo-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, 'profile.json');
  const actions = createProfileActions({ window: {}, dialog: {
    showSaveDialog: async () => ({ canceled: false, filePath: file }),
    showOpenDialog: async () => ({ canceled: false, filePaths: [file] })
  } });
  assert.equal(await actions.save(config), true);
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), profile);
  assert.deepEqual(await actions.load(), profile);
  await writeFile(file, 'x'.repeat(16385));
  await assert.rejects(actions.load(), /oversized/);
});

test('canceled native dialogs do not read or write files', async () => {
  const actions = createProfileActions({ window: {}, dialog: {
    showSaveDialog: async () => ({ canceled: true }),
    showOpenDialog: async () => ({ canceled: true })
  } });
  assert.equal(await actions.save(config), false);
  assert.equal(await actions.load(), null);
});
