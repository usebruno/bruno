import http from 'node:http';
import net, { type AddressInfo } from 'node:net';
import axios from 'axios';
import { getOrCreateHttpAgent, clearAgentCache } from '../utils/agent-cache';

const BODY = 'hello';
// The server declares 5 bytes but sends more after them, like the echo server in #7121
const EXCESS = 'world, these bytes are past Content-Length';
const withExcess = `HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\nContent-Length: ${BODY.length}\r\n\r\n${BODY}${EXCESS}`;
const CONTENT_LENGTH_ONLY = `HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\nContent-Length: ${BODY.length}\r\n\r\n${BODY}`;

type RawServer = { url: string; connections: () => number; close: () => Promise<void> };

// Replies with raw bytes so the response can break HTTP rules a real server library would refuse to send
const startRawServer = (respond: (path: string) => string): Promise<RawServer> => new Promise((resolve) => {
  let connections = 0;
  const sockets = new Set<net.Socket>();
  const server = net.createServer((socket) => {
    connections++;
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => {});
    socket.on('data', (data) => socket.write(respond(data.toString('latin1').split(' ')[1])));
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

const cachedAgent = ({ keepAlive = true, timeline = null as any[] | null } = {}) =>
  getOrCreateHttpAgent({ AgentClass: http.Agent, options: { keepAlive }, timeline, disableCache: true }) as http.Agent;

// The CLI buffers responses with responseType 'arraybuffer'
const fetchBody = async (url: string, agent: http.Agent) => {
  const response = await axios.get(url, { httpAgent: agent, responseType: 'arraybuffer', proxy: false });
  return Buffer.from(response.data).toString('latin1');
};

describe('responses followed by bytes past their end', () => {
  let server: RawServer;

  afterEach(async () => {
    clearAgentCache();
    await server?.close();
  });

  it.each<[string, any[] | null]>([
    ['a plain agent, as the CLI uses', null],
    ['a timeline agent, as the app uses', []]
  ])('returns the body Content-Length declares and drops the rest, on %s', async (_label, timeline) => {
    server = await startRawServer(() => withExcess);
    await expect(fetchBody(server.url, cachedAgent({ timeline }))).resolves.toBe(BODY);
  });

  it('closes the connection that carried the extra bytes and reuses the others', async () => {
    server = await startRawServer((path) => (path === '/excess' ? withExcess : CONTENT_LENGTH_ONLY));
    const agent = cachedAgent();
    const connectionsAfter: number[] = [];

    for (const path of ['/normal', '/normal', '/excess', '/normal', '/normal']) {
      expect(await fetchBody(`${server.url}${path}`, agent)).toBe(BODY);
      await new Promise((done) => setImmediate(done));
      connectionsAfter.push(server.connections());
    }

    expect(connectionsAfter).toEqual([1, 1, 1, 2, 2]);
  });

  it('still fails on agents that did not come from the cache', async () => {
    server = await startRawServer(() => withExcess);
    await expect(fetchBody(server.url, new http.Agent({ keepAlive: true }))).rejects.toMatchObject({ code: 'HPE_INVALID_CONSTANT' });
  });
});
