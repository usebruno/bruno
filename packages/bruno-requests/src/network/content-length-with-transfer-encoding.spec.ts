import http from 'node:http';
import net, { type AddressInfo } from 'node:net';
import axios from 'axios';
import { getOrCreateHttpAgent, clearAgentCache } from '../utils/agent-cache';

const BODY = '{"hello":"world"}';
const CHUNKED_BODY = `${BODY.length.toString(16)}\r\n${BODY}\r\n0\r\n\r\n`;
const bothHeaders = (contentLength: number = BODY.length) =>
  `HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nTransfer-Encoding: chunked\r\nContent-Length: ${contentLength}\r\n\r\n${CHUNKED_BODY}`;
const CONTENT_LENGTH_ONLY = `HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: ${BODY.length}\r\n\r\n${BODY}`;

type RawServer = { url: string; connections: () => number; close: () => Promise<void> };

// Replies with raw bytes so the response can break HTTP rules a real server library would refuse to send
const startRawServer = (respond: (path: string) => string, { keepOpen = false } = {}): Promise<RawServer> => new Promise((resolve) => {
  let connections = 0;
  const sockets = new Set<net.Socket>();
  const server = net.createServer((socket) => {
    connections++;
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => {});
    socket.on('data', (data) => {
      const raw = respond(data.toString('latin1').split(' ')[1]);
      if (keepOpen) {
        socket.write(raw);
      } else {
        socket.end(raw);
      }
    });
  });
  server.listen(0, '127.0.0.1', () => {
    const { port } = server.address() as AddressInfo;
    resolve({
      url: `http://127.0.0.1:${port}`,
      connections: () => connections,
      close: () => new Promise<void>((done) => {
        sockets.forEach((socket) => socket.destroy());
        server.close(() => done());
      })
    });
  });
});

type Result = { body?: string; headers?: http.IncomingHttpHeaders; errorCode?: string };

const get = (url: string, agent: http.Agent): Promise<Result> => new Promise((resolve) => {
  http.get(url, { agent }, (res) => {
    let body = '';
    res.setEncoding('latin1');
    res.on('data', (chunk) => (body += chunk));
    res.on('end', () => resolve({ body, headers: res.headers }));
  }).on('error', (err: Error & { code?: string }) => resolve({ errorCode: err.code }));
});

const cachedAgent = ({ disableCache = false, keepAlive = false, maxSockets = Infinity, timeline = null as any[] | null } = {}) =>
  getOrCreateHttpAgent({ AgentClass: http.Agent, options: { keepAlive, maxSockets }, timeline, disableCache }) as http.Agent;

describe('responses with both Content-Length and Transfer-Encoding', () => {
  let server: RawServer;

  afterEach(async () => {
    clearAgentCache();
    await server?.close();
  });

  it('runs on a Node version that has the parser internals the fix relies on', () => {
    const { HTTPParser } = require('_http_common');
    expect(typeof HTTPParser.kLenientChunkedLength).toBe('number');
    expect(typeof HTTPParser.prototype.initialize).toBe('function');
  });

  it('reads the chunked body and keeps Content-Length in the headers', async () => {
    server = await startRawServer(() => bothHeaders());
    const result = await get(server.url, cachedAgent());
    expect(result.errorCode).toBeUndefined();
    expect(result.body).toBe(BODY);
    expect(result.headers?.['content-length']).toBe(String(BODY.length));
    expect(result.headers?.['transfer-encoding']).toBe('chunked');
  });

  it.each([5, 500])('returns the whole chunked body when Content-Length is %i', async (contentLength) => {
    server = await startRawServer(() => bothHeaders(contentLength));
    const result = await get(server.url, cachedAgent());
    expect(result.body).toBe(BODY);
    expect(result.headers?.['content-length']).toBe(String(contentLength));
  });

  it('works for agents built with the cache disabled', async () => {
    server = await startRawServer(() => bothHeaders());
    const result = await get(server.url, cachedAgent({ disableCache: true }));
    expect(result.body).toBe(BODY);
  });

  it('reads the final response of a redirect followed by axios', async () => {
    server = await startRawServer((path) => (path === '/start'
      ? 'HTTP/1.1 302 Found\r\nLocation: /end\r\nContent-Length: 0\r\n\r\n'
      : bothHeaders()));
    const response = await axios.get(`${server.url}/start`, { httpAgent: cachedAgent(), maxRedirects: 5, responseType: 'text', proxy: false });
    expect(response.request.path).toBe('/end');
    expect(response.data).toBe(BODY);
    expect(response.headers['content-length']).toBe(String(BODY.length));
  });

  it.each<[string, any[] | null]>([
    ['a plain agent', null],
    ['a timeline agent, as the app uses', []]
  ])('closes the connection after a response with both headers and reuses it otherwise, on %s', async (_label, timeline) => {
    server = await startRawServer((path) => (path === '/both' ? bothHeaders() : CONTENT_LENGTH_ONLY), { keepOpen: true });
    const agent = cachedAgent({ keepAlive: true, timeline });
    const connectionsAfter: number[] = [];

    for (const path of ['/normal', '/normal', '/both', '/normal', '/normal']) {
      const result = await get(`${server.url}${path}`, agent);
      expect(result.body).toBe(BODY);
      await new Promise((done) => setImmediate(done));
      connectionsAfter.push(server.connections());
    }

    expect(connectionsAfter).toEqual([1, 1, 1, 2, 2]);
  });

  it('does not hand the connection of a response with both headers to a queued request', async () => {
    server = await startRawServer((path) => (path === '/both' ? bothHeaders() : CONTENT_LENGTH_ONLY), { keepOpen: true });
    const agent = cachedAgent({ keepAlive: true, maxSockets: 1 });

    const [both, queued] = await Promise.all([get(`${server.url}/both`, agent), get(`${server.url}/normal`, agent)]);

    expect(both.body).toBe(BODY);
    expect(queued.body).toBe(BODY);
    expect(server.connections()).toBe(2);
  });

  it('still rejects the response on agents that did not come from the cache', async () => {
    server = await startRawServer(() => bothHeaders());
    const result = await get(server.url, new http.Agent({ keepAlive: false }));
    expect(result.errorCode).toBe('HPE_INVALID_CONTENT_LENGTH');
  });
});
