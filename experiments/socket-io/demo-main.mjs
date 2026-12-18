import { app, BrowserWindow, ipcMain, dialog } from 'electron';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { writeFile } from 'node:fs/promises';
import { createProfileActions } from './demo-profile.mjs';
import { createNativeDraftActions } from './demo-native.mjs';
import { io } from 'socket.io-client';
import { SocketIoClient } from './socket-io-client.mjs';
import { channels, registerDemoIpc } from './demo-ipc.mjs';

const smoke = process.argv.includes('--smoke-test');
const screenshotPath = smoke ? process.env.SOCKET_IO_DEMO_SCREENSHOT : undefined;
let window;
let dispose;
let server;
let watchdog;

const shutdown = async (code) => {
  clearTimeout(watchdog);
  dispose?.();
  dispose = null;
  if (server) {
    await new Promise((resolve) => server.close(resolve));
    server = null;
  }
  app.exit(code);
};

app.whenReady().then(async () => {
  window = new BrowserWindow({
    width: 960, height: screenshotPath ? 1000 : 760, minWidth: 560, minHeight: 500,
    show: !smoke || Boolean(screenshotPath),
    webPreferences: {
      preload: fileURLToPath(new URL('./demo-preload.cjs', import.meta.url)),
      contextIsolation: true, nodeIntegration: false, sandbox: true
    }
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event) => event.preventDefault());
  const contents = window.webContents;
  const client = new SocketIoClient(io, (event) => {
    if (!contents.isDestroyed()) contents.send(channels.event, event);
  });
  dispose = registerDemoIpc({ ipcMain, webContents: contents, client, profiles: createProfileActions({ dialog, window }), drafts: createNativeDraftActions({ dialog, window }) });
  window.on('closed', () => { dispose?.(); dispose = null; window = null; });
  await window.loadFile(fileURLToPath(new URL('./demo.html', import.meta.url)));
  if (!smoke) return;

  watchdog = setTimeout(() => { console.error('Desktop smoke test timed out'); app.exit(1); }, 15000);
  const { Server } = await import('socket.io');
  const httpServer = createServer();
  server = new Server(httpServer);
  server.of('/chat').on('connection', (socket) => {
    socket.on('echo', (...args) => socket.emit('reply', ...args));
    socket.on('ack', (value, reply) => reply(value, false, 0));
  });
  httpServer.listen(0, '127.0.0.1');
  await once(httpServer, 'listening');
  const url = `http://127.0.0.1:${httpServer.address().port}/chat`;
  // Exercise the context-isolated preload, main-process IPC and real network transport.
  const result = await contents.executeJavaScript(`(async () => {
    const api = window.socketDemo;
    const events = [];
    const unsubscribe = api.onEvent(event => events.push(event));
    const wait = async (type) => {
      const deadline = Date.now() + 4000;
      while (Date.now() < deadline) {
        const match = events.find(event => event.type === type);
        if (match) return match;
        await new Promise(resolve => setTimeout(resolve, 20));
      }
      throw new Error('Missing event: ' + type);
    };
    try {
      document.querySelector('#url').value = ${JSON.stringify(url)};
      await api.connect({ url: ${JSON.stringify(url)} });
      await wait('connected');
      await api.send({ event: 'echo', args: ['hello', false, 0] });
      const incoming = await wait('incoming');
      const ack = await api.send({ event: 'ack', args: ['hello'], acknowledgement: true });
      await api.disconnect();
      await wait('disconnected');
      return { incoming: incoming.args, ack, timeline: document.querySelector('#timeline').textContent };
    } finally { unsubscribe(); }
  })()`);
  const expected = JSON.stringify(['hello', false, 0]);
  if (JSON.stringify(result.incoming) !== expected || JSON.stringify(result.ack) !== expected || !result.timeline.includes('reply')) {
    throw new Error('Desktop IPC smoke test did not receive expected event, acknowledgement or timeline entry');
  }
  console.log('Socket.IO desktop smoke test passed: real connection, event, acknowledgement, timeline and disconnect.');
  if (screenshotPath) {
    // A visible, painted compositor surface is required for capture on Xvfb.
    window.show();
    await contents.executeJavaScript(`new Promise(resolve => {
      const wait = () => {
        if (document.querySelector('#status').textContent !== 'disconnected') {
          requestAnimationFrame(wait);
          return;
        }
        requestAnimationFrame(() => requestAnimationFrame(resolve));
      };
      requestAnimationFrame(wait);
    })`);
    const screenshot = await contents.capturePage();
    if (screenshot.isEmpty()) throw new Error('Desktop screenshot is empty');
    await writeFile(screenshotPath, screenshot.toPNG());
  }
  await shutdown(0);
}).catch(async (error) => { console.error(error); await shutdown(1); });

app.on('window-all-closed', () => { if (!smoke) app.quit(); });
