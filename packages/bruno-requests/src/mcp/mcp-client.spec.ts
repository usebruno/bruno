import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import type { FetchLike } from '@modelcontextprotocol/client';
import { McpClient, type McpEvents, type McpStdioConfig } from './mcp-client';
import { toMcpError } from './mcp-error';
import { MAX_MESSAGE_BYTES } from './message-tap';
import { createModernFetch } from './test-support/modern-server';
import { createLegacyFetch, handleMessage, type Override, type ReceivedMessage, type Reply } from './test-support/legacy-server';

type ConnectArgs = Parameters<McpClient['connect']>[0];

interface Emitted {
  channel: keyof McpEvents;
  itemUid: string;
  collectionUid: string;
  payload: McpEvents[keyof McpEvents];
}

// A logged message as the tests read it.
type Traffic = ReceivedMessage & { result?: Record<string, unknown> };

const URL_UNDER_TEST = 'http://mcp.test/mcp';
const STDIO_SERVER = path.join(__dirname, 'test-support/stdio-server.ts');

const waitFor = async (check: () => boolean) => {
  for (let attempt = 0; attempt < 200; attempt++) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('condition not met');
};

const isAlive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// The request a fetch was asked to send, if it has a body.
const sentIn = (init?: RequestInit): ReceivedMessage | null => (init?.body ? JSON.parse(init.body as string) : null);

const never = () => new Promise<Response>(() => {});

const deferred = () => {
  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { held, release };
};

const textOf = (content: unknown) => (content as { text: string }).text;

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const unusedPort = () =>
  new Promise<number>((resolve) => {
    const server = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = server.address() as net.AddressInfo;
      server.close(() => resolve(port));
    });
  });

// A modern server whose answer to `method` is replaced with `result`.
const createOverriddenFetch = (method: string, result: unknown, seen: ReceivedMessage[] = []): FetchLike => {
  const server = createModernFetch();
  return async (url, init) => {
    const message = sentIn(init);
    if (message?.method !== method) return server(url, init);
    seen.push(message);
    return jsonResponse({ jsonrpc: '2.0', id: message.id, result });
  };
};

describe('McpClient', () => {
  let events: Emitted[];
  let client: McpClient;

  const connectArgs = (fetch?: FetchLike, extra: Partial<ConnectArgs> = {}): ConnectArgs => ({
    itemUid: 'item1',
    collectionUid: 'col1',
    config: { transport: 'http', url: URL_UNDER_TEST, headers: {}, fetch },
    timeout: 5000,
    ...extra
  });

  const eventsOn = <Channel extends keyof McpEvents>(channel: Channel) =>
    events.filter((event) => event.channel === channel).map((event) => event.payload as McpEvents[Channel]);
  const traffic = () =>
    eventsOn('main:mcp:message').map((payload) => ({ ...payload, message: payload.message as Traffic }));
  const statuses = () => eventsOn('main:mcp:status').map((payload) => payload.status);
  const echo = (text: string, options = { callId: 'c1' }) =>
    client.callTool('item1', { name: 'echo', arguments: { text } }, options);

  beforeEach(() => {
    events = [];
    client = new McpClient((channel, itemUid, collectionUid, payload) => {
      events.push({ channel, itemUid, collectionUid, payload });
    });
  });

  afterEach(async () => {
    await client.closeAll();
  });

  it.each([
    ['modern', createModernFetch],
    ['legacy', createLegacyFetch]
  ])('connects and calls a tool on a %s server', async (era, makeFetch) => {
    const session = await client.connect(connectArgs(makeFetch()));
    expect(session.era).toBe(era);
    expect(session.serverInfo?.name).toBe(`${era}-test`);

    const { tools } = await client.list('item1');
    expect(tools.map((tool) => tool.name)).toContain('echo');

    const { result, durationMs } = await echo('hi');
    expect(textOf(result.content[0])).toBe('hi');
    expect(durationMs).toBeGreaterThanOrEqual(0);
  });

  it('lists empty arrays for capabilities the server does not advertise', async () => {
    await client.connect(connectArgs(createLegacyFetch()));
    const lists = await client.list('item1');
    expect(lists.resources).toEqual([]);
    expect(lists.resourceTemplates).toEqual([]);
    expect(lists.prompts).toEqual([]);
  });

  it('returns isError results instead of throwing', async () => {
    await client.connect(connectArgs(createModernFetch()));
    const { result } = await client.callTool('item1', { name: 'fail', arguments: {} }, { callId: 'c1' });
    expect(result.isError).toBe(true);
  });

  it('emits sent and received messages', async () => {
    await client.connect(connectArgs(createLegacyFetch()));
    await echo('hi');

    const messages = traffic();
    const initialize = messages.find((m) => m.direction === 'sent' && m.message.method === 'initialize');
    const sent = messages.find((m) => m.direction === 'sent' && m.message.method === 'tools/call');
    expect(initialize).toBeDefined();
    expect(sent).toBeDefined();
    expect(messages.some((m) => m.direction === 'received' && m.message.id === sent?.message.id)).toBe(true);
  });

  it('sends configured headers', async () => {
    const seen: unknown[] = [];
    const server = createLegacyFetch();
    const fetch: FetchLike = async (url, init) => {
      seen.push(new Headers(init?.headers).get('x-test'));
      return server(url, init);
    };

    await client.connect(connectArgs(fetch, { config: { transport: 'http', url: URL_UNDER_TEST, headers: { 'x-test': '1' }, fetch } }));

    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((value) => value === '1')).toBe(true);
  });

  it('reports HTTP status and body on 401', async () => {
    const fetch: FetchLike = async () => new Response('token expired', { status: 401 });

    await expect(client.connect(connectArgs(fetch))).rejects.toMatchObject({
      status: 401,
      data: 'token expired',
      message: expect.any(String)
    });
    expect(statuses()).toEqual(['connecting', 'error']);
    expect(eventsOn('main:mcp:status')[1].error?.status).toBe(401);
    expect(client.isConnected('item1')).toBe(false);
  });

  it('keeps a response the SDK rejects visible in messages', async () => {
    const fetch = createLegacyFetch((message) =>
      message.method === 'tools/call' ? { jsonrpc: '2.0', id: message.id as number, result: { content: 5 } } : null
    );
    await client.connect(connectArgs(fetch));

    await expect(echo('hi')).rejects.toMatchObject({ message: expect.any(String) });

    const received = traffic().filter((m) => m.direction === 'received');
    expect(received.some((m) => m.message.result?.content === 5)).toBe(true);
  });

  it('times out a slow call and stays connected', async () => {
    await client.connect(connectArgs(createModernFetch()));

    await expect(
      client.callTool('item1', { name: 'slow', arguments: {} }, { callId: 'c1', timeout: 50 })
    ).rejects.toMatchObject({ message: expect.stringMatching(/timed? ?out/i) });

    expect(client.isConnected('item1')).toBe(true);
  });

  it('cancel() rejects the pending call', async () => {
    await client.connect(connectArgs(createModernFetch()));

    const pending = client.callTool('item1', { name: 'slow', arguments: {} }, { callId: 'c1' });
    const assertion = expect(pending).rejects.toMatchObject({ message: expect.stringMatching(/cancel|abort/i) });
    client.cancel('item1', 'c1');

    await assertion;
  });

  it('close() emits disconnected and isConnected is false', async () => {
    await client.connect(connectArgs(createLegacyFetch()));
    expect(client.isConnected('item1')).toBe(true);

    await client.close('item1');

    expect(client.isConnected('item1')).toBe(false);
    expect(statuses()).toEqual(['connecting', 'connected', 'disconnected']);
    await expect(echo('hi')).rejects.toMatchObject({ message: 'Not connected' });
  });

  it('connecting the same item twice closes the first connection', async () => {
    await client.connect(connectArgs(createLegacyFetch()));
    await client.connect(connectArgs(createLegacyFetch()));

    expect(statuses()).toEqual(['connecting', 'connected', 'disconnected', 'connecting', 'connected']);
    expect(textOf((await echo('again')).result.content[0])).toBe('again');
  });

  it('closeForCollection() closes only that collection', async () => {
    await client.connect(connectArgs(createLegacyFetch()));
    await client.connect(connectArgs(createLegacyFetch(), { itemUid: 'item2', collectionUid: 'col2' }));

    await client.closeForCollection('col1');

    expect(client.isConnected('item1')).toBe(false);
    expect(client.isConnected('item2')).toBe(true);
  });

  it('closeForCollection() spares the connection that replaced one of its items in another collection', async () => {
    const server = createLegacyFetch();
    const { held: ended, release } = deferred();
    const fetch: FetchLike = async (url, init = {}) => {
      if (init?.method === 'DELETE') {
        await ended;
        return new Response(null, { status: 200 });
      }
      const response = await server(url, init);
      response.headers.set('mcp-session-id', 'session-1');
      return response;
    };
    await client.connect(connectArgs(fetch));
    const replacement = client.connect(connectArgs(createLegacyFetch(), { collectionUid: 'col2' }));

    let isDone = false;
    const closing = client.closeForCollection('col1').then(() => {
      isDone = true;
    });
    await sleep(50);
    expect(isDone).toBe(false);

    release();
    await Promise.all([closing, replacement]);
    expect(client.isConnected('item1')).toBe(true);
  });

  it('does not connect when closed on hearing that it is connecting', async () => {
    const methods: unknown[] = [];
    const server = createLegacyFetch();
    const closing: McpClient = new McpClient((channel, itemUid, collectionUid, payload) => {
      if ((payload as McpEvents['main:mcp:status']).status === 'connecting') closing.close(itemUid);
    });

    await expect(closing.connect(connectArgs(async (url, init) => {
      methods.push(sentIn(init)?.method);
      return server(url, init);
    }))).rejects.toEqual({ message: 'Connection closed' });

    expect(closing.isConnected('item1')).toBe(false);
    expect(methods).toEqual([]);
  });

  it('ends the session even when reporting the disconnect fails', async () => {
    const report = jest.spyOn(console, 'error').mockImplementation(() => {});
    const methods: unknown[] = [];
    const server = createLegacyFetch();
    const failing = new McpClient((channel, itemUid, collectionUid, payload) => {
      if ((payload as McpEvents['main:mcp:status']).status === 'disconnected') throw new Error('window is gone');
    });

    try {
      await failing.connect(connectArgs(async (url, init = {}) => {
        methods.push(init.method);
        const response = await server(url, init);
        response.headers.set('mcp-session-id', 'session-1');
        return response;
      }));

      await failing.close('item1');

      expect(methods).toContain('DELETE');
      expect(report).toHaveBeenCalled();
    } finally {
      report.mockRestore();
    }
  });

  it('truncates a logged message over 1048576 bytes but returns the full result', async () => {
    await client.connect(connectArgs(createLegacyFetch()));
    const big = 'a'.repeat(MAX_MESSAGE_BYTES + 10);

    const { result } = await echo(big);

    expect(textOf(result.content[0])).toHaveLength(big.length);
    const received = traffic().filter((m) => m.direction === 'received' && m.truncated);
    expect(received).toHaveLength(1);
    expect(typeof received[0].message).toBe('string');
    expect((received[0].message as unknown as string).length).toBeLessThanOrEqual(MAX_MESSAGE_BYTES);
  });

  describe('stdio', () => {
    const stdioArgs = (flags: string[] = [], config: Partial<McpStdioConfig> = {}): ConnectArgs => ({
      itemUid: 'item1',
      collectionUid: 'col1',
      config: { transport: 'stdio', command: process.execPath, args: [STDIO_SERVER, ...flags], cwd: __dirname, env: {}, ...config },
      timeout: 5000
    });
    const stderr = () => eventsOn('main:mcp:log').map((payload) => payload.text).join('');
    // An empty file reads as 0, and signalling 0 would reach the test runner's own process group.
    const recordedPids = (pidFile: string) =>
      (fs.existsSync(pidFile) ? fs.readFileSync(pidFile, 'utf8').split('\n').map(Number).filter((pid) => pid > 0) : []);

    it('connects over stdio and calls echo', async () => {
      const session = await client.connect(stdioArgs());
      expect(session.era).toBe('legacy');
      expect(textOf((await echo('over stdio')).result.content[0])).toBe('over stdio');
    });

    it('emits stderr as log events', async () => {
      await client.connect(stdioArgs());
      await waitFor(() => stderr().includes('pid='));
    });

    it('keeps a character whose bytes arrive apart on stderr', async () => {
      await client.connect(stdioArgs(['--split-stderr']));

      await waitFor(() => stderr().includes('\u00e9\n') || stderr().includes('\ufffd'));

      expect(stderr()).not.toContain('\ufffd');
    });

    it('does not pass the parent environment through', async () => {
      process.env.BRUNO_PARENT_ONLY = 'leaked';
      try {
        await client.connect(stdioArgs(['--print-env', 'BRUNO_PARENT_ONLY']));
        await waitFor(() => stderr().includes('env=[]'));
      } finally {
        delete process.env.BRUNO_PARENT_ONLY;
      }
    });

    it('passes configured environment variables', async () => {
      await client.connect(stdioArgs(['--print-env', 'BRUNO_CONFIGURED'], { env: { BRUNO_CONFIGURED: 'yes' } }));
      await waitFor(() => stderr().includes('env=[yes]'));
    });

    it('passes arguments with spaces and empty arguments unchanged', async () => {
      await client.connect(stdioArgs(['--echo-args', 'a b', '']));
      await waitFor(() => stderr().includes(`args=${JSON.stringify(['--echo-args', 'a b', ''])}`));
    });

    it('reports a missing command by name', async () => {
      await expect(client.connect(stdioArgs([], { command: 'bruno-no-such-command' }))).rejects.toMatchObject({
        message: expect.stringContaining('bruno-no-such-command')
      });
      expect(statuses()).toEqual(['connecting', 'error']);
    });

    it('fails the pending call with the exit code when the process exits', async () => {
      await client.connect(stdioArgs(['--exit-on-call']));

      await expect(echo('boom')).rejects.toMatchObject({ exitCode: 3, stderr: expect.stringContaining('pid=') });

      expect(statuses()).toEqual(['connecting', 'connected', 'disconnected']);
      expect(client.isConnected('item1')).toBe(false);
    });

    it('survives a non-JSON line on stdout', async () => {
      await client.connect(stdioArgs(['--noise']));
      expect(textOf((await echo('still here')).result.content[0])).toBe('still here');
    });

    it('close() during a connect stops the server at once and starts nothing more', async () => {
      const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'bruno-mcp-'));
      const pidFile = path.join(directory, 'pids');
      const pids = () => recordedPids(pidFile);

      try {
        const connecting = client.connect({ ...stdioArgs(['--silent', pidFile]), timeout: 1500 });
        const rejected = expect(connecting).rejects.toEqual({ message: 'Connection closed' });
        await waitFor(() => pids().length > 0);

        const closedAt = Date.now();
        await client.close('item1');
        await rejected;

        expect(Date.now() - closedAt).toBeLessThan(1000);
        await sleep(2000);
        expect(pids()).toHaveLength(1);
        expect(isAlive(pids()[0])).toBe(false);
      } finally {
        pids().filter(isAlive).forEach((pid) => process.kill(pid, 'SIGKILL'));
        fs.rmSync(directory, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
      }
    }, 15000);

    it.each([
      ['right after the handshake', '--exit-after-initialize'],
      ['as soon as it is listened to', '--exit-on-listen']
    ])('does not stay connecting or connected when the server exits %s', async (when, flag) => {
      const outcome = client.connect(stdioArgs([flag])).then(() => 'settled', () => 'settled');

      expect(await Promise.race([outcome, sleep(4000).then(() => 'hung')])).toBe('settled');
      await waitFor(() => !client.isConnected('item1'));
      expect(['error', 'disconnected']).toContain(statuses()[statuses().length - 1]);
    }, 15000);

    it('leaves no server behind when a connect fails', async () => {
      const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'bruno-mcp-'));
      const pidFile = path.join(directory, 'pids');
      const pids = () => recordedPids(pidFile);

      try {
        await expect(client.connect({ ...stdioArgs(['--silent', pidFile, '--ignore-sigterm']), timeout: 500 })).rejects.toMatchObject({
          message: expect.any(String)
        });
        await client.closeAll();

        await waitFor(() => pids().length > 0 && !pids().some(isAlive));
      } finally {
        pids().filter(isAlive).forEach((pid) => process.kill(pid, 'SIGKILL'));
        fs.rmSync(directory, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
      }
    }, 20000);

    it('close() does not finish while the probed server is still running', async () => {
      const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'bruno-mcp-'));
      const pidFile = path.join(directory, 'pids');
      const pids = () => recordedPids(pidFile);

      try {
        const connecting = client.connect(stdioArgs(['--silent', pidFile, '--ignore-sigterm'])).catch(() => {});
        await waitFor(() => pids().length > 0);
        // Long enough for the server to have set up ignoring SIGTERM.
        await sleep(300);

        await client.close('item1');

        expect(pids().filter(isAlive)).toEqual([]);
        await connecting;
      } finally {
        pids().filter(isAlive).forEach((pid) => process.kill(pid, 'SIGKILL'));
        fs.rmSync(directory, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
      }
    }, 20000);

    it('closeAll() leaves no child process', async () => {
      await client.connect(stdioArgs());
      await waitFor(() => stderr().includes('pid='));
      const pid = Number(stderr().match(/pid=(\d+)/)?.[1]);

      await client.closeAll();

      expect(() => process.kill(pid, 0)).toThrow();
    });
  });

  it('reads a resource and gets a prompt', async () => {
    await client.connect(connectArgs(createModernFetch()));
    const lists = await client.list('item1');
    expect(lists.resources.map((resource) => resource.uri)).toEqual(['notes://one']);
    expect(lists.prompts.map((prompt) => prompt.name)).toEqual(['greet']);

    const resource = await client.readResource('item1', { uri: 'notes://one' }, { callId: 'r1' });
    expect(textOf(resource.result.contents[0])).toBe('first note');

    const prompt = await client.getPrompt('item1', { name: 'greet', arguments: { name: 'Ada' } }, { callId: 'p1' });
    expect(textOf(prompt.result.messages[0].content)).toBe('Greet Ada');
  });

  it('asks the server every time instead of serving cached results', async () => {
    const seen: ReceivedMessage[] = [];
    const fetch = createOverriddenFetch(
      'resources/read',
      { resultType: 'complete', contents: [{ uri: 'notes://one', text: 'x' }], ttlMs: 60000, cacheScope: 'private' },
      seen
    );
    await client.connect(connectArgs(fetch));

    await client.readResource('item1', { uri: 'notes://one' }, { callId: 'r1' });
    await client.readResource('item1', { uri: 'notes://one' }, { callId: 'r2' });

    expect(seen).toHaveLength(2);
  });

  // A legacy server with the given capabilities, answering every other method as usual.
  const legacyWith = (capabilities: Record<string, unknown>, override?: Override) => createLegacyFetch((message) => {
    if (message.method === 'initialize') {
      const answer = handleMessage(message);
      return answer && { ...answer, result: { ...answer.result, capabilities } };
    }
    return override?.(message);
  });

  const failure = (message: ReceivedMessage, code: number): Reply => ({ jsonrpc: '2.0', id: message.id as number, error: { code, message: 'broken' } });

  it('lists nothing for a list method the server does not implement', async () => {
    const fetch = legacyWith({ tools: {}, resources: {} }, (message) => {
      if (message.method === 'resources/list') return { jsonrpc: '2.0', id: message.id as number, result: { resources: [] } };
      return null;
    });
    await client.connect(connectArgs(fetch));

    const lists = await client.list('item1');

    expect(lists.resourceTemplates).toEqual([]);
    expect(lists.errors).toBeUndefined();
  });

  it('keeps the other lists when one of them fails', async () => {
    const fetch = legacyWith({ tools: {}, prompts: {} }, (message) =>
      message.method === 'prompts/list' ? failure(message, -32603) : null
    );
    await client.connect(connectArgs(fetch));

    const lists = await client.list('item1');

    expect(lists.tools.map((tool) => tool.name)).toEqual(['echo']);
    expect(lists.prompts).toEqual([]);
    expect(lists.errors).toEqual([expect.objectContaining({ kind: 'prompts', code: -32603 })]);
  });

  it('follows a list over its pages', async () => {
    const page = (message: ReceivedMessage, name: string, nextCursor?: string): Reply => ({
      jsonrpc: '2.0',
      id: message.id as number,
      result: { tools: [{ name, inputSchema: { type: 'object' } }], ...(nextCursor && { nextCursor }) }
    });
    const fetch = legacyWith({ tools: {} }, (message) => {
      if (message.method !== 'tools/list') return null;
      return message.params?.cursor ? page(message, 'second', undefined) : page(message, 'first', 'more');
    });
    await client.connect(connectArgs(fetch));

    const { tools } = await client.list('item1');

    expect(tools.map((tool) => tool.name)).toEqual(['first', 'second']);
  });

  it('reports a list-changed notice with its kind', async () => {
    const server = legacyWith({ tools: { listChanged: true } });
    const fetch: FetchLike = async (url, init = {}) => {
      const message = sentIn(init);
      if (message?.method !== 'tools/call') return server(url, init);

      const serverEvents = [
        { jsonrpc: '2.0', method: 'notifications/tools/list_changed' },
        { jsonrpc: '2.0', id: message.id as number, result: { content: [] } }
      ];
      return new Response(serverEvents.map((event) => `event: message\ndata: ${JSON.stringify(event)}\n\n`).join(''), {
        status: 200,
        headers: { 'content-type': 'text/event-stream' }
      });
    };
    await client.connect(connectArgs(fetch));

    await echo('hi');

    await waitFor(() => eventsOn('main:mcp:list-changed').length > 0);
    expect(eventsOn('main:mcp:list-changed')).toEqual([{ kind: 'tools' }]);
  });

  it('does not wait on a server that never answers the end of its session', async () => {
    const server = createLegacyFetch();
    const fetch: FetchLike = async (url, init = {}) => {
      if (init?.method === 'DELETE') return never();
      const response = await server(url, init);
      response.headers.set('mcp-session-id', 'session-1');
      return response;
    };
    await client.connect(connectArgs(fetch));

    await client.close('item1');

    expect(client.isConnected('item1')).toBe(false);
  });

  it('does not come back connected when closed while connecting', async () => {
    const server = createLegacyFetch();
    const { held, release } = deferred();
    let asked = false;
    const fetch: FetchLike = async (url, init) => {
      if (String(init?.body).includes('"initialize"')) {
        asked = true;
        await held;
      }
      return server(url, init);
    };

    const connecting = client.connect(connectArgs(fetch));
    const assertion = expect(connecting).rejects.toMatchObject({ message: expect.any(String) });
    await waitFor(() => asked);
    await client.close('item1');
    release();

    await assertion;
    expect(client.isConnected('item1')).toBe(false);
    expect(statuses()).toEqual(['connecting', 'disconnected']);
  });

  // A legacy server whose session never confirms it ended, so closing it takes a while.
  const slowToClose = (server: FetchLike = createLegacyFetch()): FetchLike => {
    return async (url: string | URL, init: RequestInit = {}) => {
      if (init?.method === 'DELETE') return never();
      const response = await server(url, init);
      response.headers.set('mcp-session-id', 'session-1');
      return response;
    };
  };

  const recording = (seen: unknown[]): FetchLike => {
    const server = createLegacyFetch();
    return (url: string | URL, init: RequestInit = {}) => {
      if (String(init?.body).includes('tools/call')) seen.push(url);
      return server(url, init);
    };
  };

  it('keeps the newest connection when connecting again while the previous one is still ending', async () => {
    const older: unknown[] = [];
    const newer: unknown[] = [];
    await client.connect(connectArgs(slowToClose()));

    const second = client.connect(connectArgs(recording(older)));
    const third = client.connect(connectArgs(recording(newer)));

    await expect(second).rejects.toEqual({ message: 'Connection closed' });
    await third;
    await echo('hi');
    expect(older).toHaveLength(0);
    expect(newer).toHaveLength(1);
  }, 15000);

  it('stays closed when closed while the previous connection is still ending', async () => {
    await client.connect(connectArgs(slowToClose()));

    const connecting = client.connect(connectArgs(createLegacyFetch()));
    const rejected = expect(connecting).rejects.toEqual({ message: 'Connection closed' });
    await client.close('item1');

    await rejected;
    expect(client.isConnected('item1')).toBe(false);
  }, 15000);

  it('close() ends a connect that the server never answers', async () => {
    let asked = false;
    const fetch: FetchLike = (url, init = {}) => {
      asked = true;
      return new Promise<Response>((resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
      });
    };
    const connecting = client.connect(connectArgs(fetch, { timeout: 3000 }));
    const rejected = expect(connecting).rejects.toEqual({ message: 'Connection closed' });
    await waitFor(() => asked);

    const closedAt = Date.now();
    await client.close('item1');
    await rejected;

    expect(Date.now() - closedAt).toBeLessThan(1000);
  });

  it.each([
    ['closeAll()', (target: McpClient) => target.closeAll()],
    ['closeForCollection()', (target: McpClient) => target.closeForCollection('col1')]
  ])('%s waits for a close that is already under way', async (name, closeEverything) => {
    const server = createLegacyFetch();
    const { held: ended, release } = deferred();
    const fetch: FetchLike = async (url, init = {}) => {
      if (init?.method === 'DELETE') {
        await ended;
        return new Response(null, { status: 200 });
      }
      const response = await server(url, init);
      response.headers.set('mcp-session-id', 'session-1');
      return response;
    };
    await client.connect(connectArgs(fetch));
    const closing = client.close('item1');

    let isDone = false;
    const closingEverything = closeEverything(client).then(() => {
      isDone = true;
    });
    await sleep(50);
    expect(isDone).toBe(false);

    release();
    await Promise.all([closing, closingEverything]);
  });

  it('reports nothing from a connection that has been replaced', async () => {
    const server = createLegacyFetch();
    const { held, release: answer } = deferred();
    let asked = false;
    const fetch = slowToClose(async (url, init) => {
      if (String(init?.body).includes('tools/list')) {
        asked = true;
        await held;
      }
      return server(url, init);
    });
    await client.connect(connectArgs(fetch));
    client.list('item1').catch(() => {});
    await waitFor(() => asked);

    const replacement = client.connect(connectArgs(createLegacyFetch()));
    answer();
    await replacement;

    expect(traffic().filter((m) => m.message.result?.tools)).toEqual([]);
  }, 15000);

  it('keeps a call cancellable after another with the same id has finished', async () => {
    await client.connect(connectArgs(createModernFetch()));
    const slow = client.callTool('item1', { name: 'slow', arguments: {} }, { callId: 'c1', timeout: 2000 });
    const assertion = expect(slow).rejects.toMatchObject({ message: expect.stringMatching(/cancel|abort/i) });
    await echo('same id');

    client.cancel('item1', 'c1');

    await assertion;
  });

  it('connects and calls when reporting a message fails', async () => {
    const report = jest.spyOn(console, 'error').mockImplementation(() => {});
    const failing = new McpClient((channel) => {
      if (channel === 'main:mcp:message') throw new Error('window is gone');
    });

    try {
      await failing.connect(connectArgs(createLegacyFetch(), { timeout: 1000 }));
      const { result } = await failing.callTool('item1', { name: 'echo', arguments: { text: 'hi' } }, { callId: 'c1' });

      expect(textOf(result.content[0])).toBe('hi');
      expect(report).toHaveBeenCalled();
    } finally {
      await failing.closeAll();
      report.mockRestore();
    }
  });

  it.each([
    ['an even', ''],
    ['an odd', 'a']
  ])('cuts a logged message between characters, at %s offset', async (offset, prefix) => {
    await client.connect(connectArgs(createLegacyFetch()));

    await echo(prefix + '\u00e9'.repeat(MAX_MESSAGE_BYTES / 2));

    const [logged] = traffic().filter((m) => m.direction === 'received' && m.truncated);
    const text = logged.message as unknown as string;
    expect(text).not.toContain('\ufffd');
    expect(Buffer.byteLength(text)).toBeLessThanOrEqual(MAX_MESSAGE_BYTES);
  });

  it('keeps the message and name of a DOMException', () => {
    expect(toMcpError(new DOMException('aborted', 'AbortError'))).toEqual({ message: 'aborted', code: 'AbortError' });
  });

  // A modern server with one tool that asks for an argument in a header, as strict servers require, and
  // whose reply does not match its own output schema.
  const typedTool = (calls: (string | null)[]): FetchLike => {
    const server = createModernFetch();
    const tool = {
      name: 'typed',
      inputSchema: { type: 'object', properties: { region: { 'type': 'string', 'x-mcp-header': 'Region' } } },
      outputSchema: { type: 'object', properties: { n: { type: 'string' } }, required: ['n'] }
    };
    return async (url, init) => {
      const message = sentIn(init);
      const reply = (body: Record<string, unknown>, status?: number) => jsonResponse({ jsonrpc: '2.0', id: message?.id, ...body }, status);

      if (message?.method === 'tools/list') {
        return reply({ result: { resultType: 'complete', tools: [tool], ttlMs: 0, cacheScope: 'private' } });
      }
      if (message?.method === 'tools/call') {
        const region = new Headers(init?.headers).get('mcp-param-region');
        calls.push(region);
        if (!region) return reply({ error: { code: -32020, message: 'Header mismatch' } }, 400);
        return reply({ result: { resultType: 'complete', content: [], structuredContent: { n: 5 } } });
      }
      return server(url, init);
    };
  };

  it('sends a listed tool\'s header arguments and returns its reply as received', async () => {
    const calls: (string | null)[] = [];
    await client.connect(connectArgs(typedTool(calls)));
    await client.list('item1');

    const { result } = await client.callTool('item1', { name: 'typed', arguments: { region: 'eu' } }, { callId: 'c1' });

    expect(calls).toEqual(['eu']);
    expect(result.structuredContent).toEqual({ n: 5 });
  });

  it('sends header arguments and keeps the reply of a tool that was not listed first', async () => {
    const calls: (string | null)[] = [];
    await client.connect(connectArgs(typedTool(calls)));

    const response = await client.callTool('item1', { name: 'typed', arguments: { region: 'eu' } }, { callId: 'c1' });

    expect(calls).toEqual(['eu']);
    expect(response.result.structuredContent).toEqual({ n: 5 });
    expect(response.schemaError).toBe('data/n must be string');
  });

  it('calls a tool whose definition cannot be fetched', async () => {
    const fetch = legacyWith({ tools: {} }, (message) => (message.method === 'tools/list' ? failure(message, -32603) : null));
    await client.connect(connectArgs(fetch));

    expect(textOf((await echo('anyway')).result.content[0])).toBe('anyway');
  });

  it('sends no call that was cancelled while its definition was being fetched', async () => {
    const server = legacyWith({ tools: {} });
    const methods: unknown[] = [];
    await client.connect(connectArgs((url, init) => {
      const method = sentIn(init)?.method;
      methods.push(method);
      return method === 'tools/list' ? never() : server(url, init);
    }));

    const cancelled = expect(echo('hi')).rejects.toMatchObject({ message: expect.stringMatching(/cancel|abort/i) });
    await waitFor(() => methods.includes('tools/list'));
    client.cancel('item1', 'c1');

    await cancelled;
    expect(methods).not.toContain('tools/call');
  });

  describe('the time limit of a call to a tool that has not been listed', () => {
    // The test moves the clock. `nextTick` and `setImmediate` stay real, so that messages still flow.
    const controlTime = () => jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate'] });

    // `waitFor` for a stopped clock: it counts turns of the event loop instead of time.
    const until = async (check: () => boolean) => {
      for (let turn = 0; turn < 1000; turn++) {
        if (check()) return;
        await new Promise(setImmediate);
      }
      throw new Error('condition not met');
    };

    // A server that holds each page of its tool list until released, and never answers a call.
    const holdingList = async (pages = 1) => {
      const server = legacyWith({ tools: {} }, (message) => {
        if (message.method !== 'tools/list') return null;
        const page = Number(message.params?.cursor || 1);
        return { jsonrpc: '2.0', id: message.id as number, result: { tools: [], ...(page < pages && { nextCursor: `${page + 1}` }) } };
      });
      const methods: unknown[] = [];
      const releases: (() => void)[] = [];
      await client.connect(connectArgs(async (url, init) => {
        const method = sentIn(init)?.method;
        methods.push(method);
        if (method === 'tools/call') return never();
        if (method === 'tools/list') {
          const { held, release } = deferred();
          releases.push(release);
          await held;
        }
        return server(url, init);
      }));
      return { methods, releases };
    };

    // A call with a limit of 500 ms. `failure` stays unset for as long as the call is waiting.
    const startCall = () => {
      const call: { failure?: unknown } = {};
      client.callTool('item1', { name: 'echo', arguments: {} }, { timeout: 500 }).catch((error) => {
        call.failure = error;
      });
      return call;
    };

    const expectTimeoutAfter = async (call: { failure?: unknown }, ms: number) => {
      await jest.advanceTimersByTimeAsync(ms - 1);
      expect(call.failure).toBeUndefined();

      await jest.advanceTimersByTimeAsync(1);
      await until(() => call.failure !== undefined);
      expect(call.failure).toMatchObject({ code: 'REQUEST_TIMEOUT', message: 'Request timed out' });
    };

    afterEach(() => {
      jest.useRealTimers();
      jest.restoreAllMocks();
    });

    it('does not send the call when the list takes longer', async () => {
      const { methods } = await holdingList();
      controlTime();

      await expectTimeoutAfter(startCall(), 500);

      expect(methods).not.toContain('tools/call');
    });

    it('does not send the call when its pages together take longer', async () => {
      const { methods, releases } = await holdingList(3);
      controlTime();
      const call = startCall();

      await until(() => releases.length === 1);
      await jest.advanceTimersByTimeAsync(300);
      releases[0]();
      await until(() => releases.length === 2);
      await expectTimeoutAfter(call, 200);

      expect(methods).not.toContain('tools/call');
    });

    it('accepts a time limit that is not a whole number', async () => {
      await client.connect(connectArgs(createLegacyFetch()));
      controlTime();

      const { result } = await client.callTool('item1', { name: 'echo', arguments: { text: 'hi' } }, { timeout: 1500.5 });

      expect(textOf(result.content[0])).toBe('hi');
    });

    it('is not affected by a change of the system clock', async () => {
      const server = createLegacyFetch();
      const realNow = Date.now;
      let jump = 0;
      jest.spyOn(Date, 'now').mockImplementation(() => realNow() + jump);
      await client.connect(connectArgs((url, init) => {
        if (sentIn(init)?.method === 'tools/list') jump = 60000;
        return server(url, init);
      }));

      const { result } = await client.callTool('item1', { name: 'echo', arguments: { text: 'hi' } }, { timeout: 30000 });

      expect(textOf(result.content[0])).toBe('hi');
    });

    it('gives the call only what the list left over', async () => {
      const { methods, releases } = await holdingList();
      controlTime();
      const call = startCall();

      await until(() => releases.length === 1);
      await jest.advanceTimersByTimeAsync(300);
      releases[0]();
      await until(() => methods.includes('tools/call'));

      await expectTimeoutAfter(call, 200);
    });
  });

  describe('a call the server never answers, on an older server', () => {
    let signals: AbortSignal[];
    let cancelled: unknown[];

    // Calls of the tool `hang` never get a response; `signals` holds the signal of each one's request.
    const hanging = () => {
      const server = createLegacyFetch();
      return (url: string | URL, init: RequestInit = {}) => {
        const message = sentIn(init);
        if (message?.method === 'notifications/cancelled') cancelled.push(message.params?.requestId);
        if (message?.params?.name !== 'hang') return server(url, init);
        return new Promise<Response>((resolve, reject) => {
          const signal = init.signal as AbortSignal;
          signals.push(signal);
          signal.addEventListener('abort', () => reject(signal.reason));
        });
      };
    };
    const hang = (callId: string, timeout?: number) => client.callTool('item1', { name: 'hang', arguments: {} }, { callId, timeout });

    beforeEach(async () => {
      signals = [];
      cancelled = [];
      await client.connect(connectArgs(hanging()));
    });

    it('closes the request when the call times out, and stays connected', async () => {
      await expect(hang('c1', 50)).rejects.toMatchObject({ message: expect.stringMatching(/timed? ?out/i) });

      expect(signals[0].aborted).toBe(true);
      expect(cancelled).toHaveLength(1);
      expect(textOf((await echo('after')).result.content[0])).toBe('after');
    });

    it('closes only the request of the call that is cancelled', async () => {
      const first = expect(hang('c1')).rejects.toMatchObject({ message: expect.stringMatching(/cancel|abort/i) });
      const second = hang('c2').catch((error) => error);
      await waitFor(() => signals.length === 2);

      client.cancel('item1', 'c1');
      await first;

      expect(signals.map((signal) => signal.aborted)).toEqual([true, false]);
      await client.close('item1');
      await second;
    });

    it('closes the request even when the cancellation cannot be sent', async () => {
      const server = hanging();
      await client.connect(connectArgs((url, init) => {
        if (sentIn(init)?.method === 'notifications/cancelled') throw new Error('offline');
        return server(url as string, init);
      }));

      await expect(hang('c1', 50)).rejects.toMatchObject({ message: expect.stringMatching(/timed? ?out/i) });

      await waitFor(() => signals[0].aborted);
    });

    it('closes the request when the connection is closed', async () => {
      const call = hang('c1').catch((error) => error);
      await waitFor(() => signals.length === 1);

      await client.close('item1');
      await call;

      expect(signals[0].aborted).toBe(true);
    });
  });

  describe('a tool with an output schema', () => {
    const outputSchema = { type: 'object', properties: { n: { type: 'string' } }, required: ['n'] };
    const replying = async (reply: Record<string, unknown>, schema: Record<string, unknown> = outputSchema) => {
      const fetch = legacyWith({ tools: {} }, (message) => {
        if (message.method === 'tools/list') {
          return { jsonrpc: '2.0', id: message.id as number, result: { tools: [{ name: 'echo', inputSchema: { type: 'object' }, outputSchema: schema }] } };
        }
        return message.method === 'tools/call' ? { jsonrpc: '2.0', id: message.id as number, result: reply } : null;
      });
      await client.connect(connectArgs(fetch));
      await client.list('item1');
      return echo('hi');
    };

    it.each([
      ['does not match it', { content: [], structuredContent: { n: 5 } }, 'data/n must be string'],
      ['has no structured content', { content: [] }, 'The tool declares an output schema but returned no structured content']
    ])('returns a reply that %s, and says so', async (problem, reply, schemaError) => {
      const response = await replying(reply);

      expect(response.result).toMatchObject(reply);
      expect(response.schemaError).toBe(schemaError);
    });

    it.each([
      ['matches it', { content: [], structuredContent: { n: 'five' } }],
      ['is an error', { content: [], isError: true }]
    ])('reports nothing about a reply that %s', async (kind, reply) => {
      const response = await replying(reply);

      expect(response).not.toHaveProperty('schemaError');
    });

    it.each([
      ['is asynchronous', { $async: true, type: 'object', required: ['x'] }, {}],
      [
        'takes too long to check',
        { type: 'object', properties: { n: { type: 'string', pattern: '^(a+)+$' } } },
        { n: `${'a'.repeat(40)}!` }
      ]
    ])('returns the reply and says it was not checked when the schema %s', async (problem, schema, structuredContent) => {
      const startedAt = Date.now();

      const response = await replying({ content: [], structuredContent }, schema);

      expect(response.result.structuredContent).toEqual(structuredContent);
      expect(response.schemaError).toMatch(/^The tool's output schema could not be checked: /);
      expect(Date.now() - startedAt).toBeLessThan(3000);
    }, 30000);

    it.each([
      ['fails', -32603],
      ['is no longer found', -32601]
    ])('still checks against a tool it knows when listing the tools %s', async (how, code) => {
      let isBroken = false;
      const fetch = legacyWith({ tools: {} }, (message) => {
        const id = message.id as number;
        if (message.method === 'tools/list') {
          return isBroken
            ? failure(message, code)
            : { jsonrpc: '2.0', id, result: { tools: [{ name: 'echo', inputSchema: { type: 'object' }, outputSchema }] } };
        }
        return message.method === 'tools/call' ? { jsonrpc: '2.0', id, result: { content: [], structuredContent: { n: 5 } } } : null;
      });
      await client.connect(connectArgs(fetch));
      await client.list('item1');
      isBroken = true;
      await client.list('item1');

      expect((await echo('hi')).schemaError).toBe('data/n must be string');
    });

    it('keeps the newest tool definitions when an older list finishes last', async () => {
      let type = 'string';
      const server = legacyWith({ tools: {} }, (message) => {
        const id = message.id as number;
        if (message.method === 'tools/list') {
          const schema = { type: 'object', properties: { n: { type } } };
          return { jsonrpc: '2.0', id, result: { tools: [{ name: 'echo', inputSchema: { type: 'object' }, outputSchema: schema }] } };
        }
        return message.method === 'tools/call' ? { jsonrpc: '2.0', id, result: { content: [], structuredContent: { n: 5 } } } : null;
      });
      const { held, release } = deferred();
      let lists = 0;
      await client.connect(connectArgs(async (url, init) => {
        const response = await server(url, init);
        if (sentIn(init)?.method === 'tools/list' && ++lists === 1) await held;
        return response;
      }));
      const older = client.list('item1');
      await waitFor(() => lists === 1);
      type = 'number';
      await client.list('item1');
      release();
      await older;

      expect(await echo('hi')).not.toHaveProperty('schemaError');
    });

    it('counts preparing the schema against the time limit', async () => {
      // Preparing this takes seconds; checking a reply against it, once prepared, is quick.
      const anyOf = Array.from({ length: 40000 }, (_, index) => ({ const: index }));

      const response = await replying({ content: [], structuredContent: { a: 1 } }, { type: 'object', properties: { a: { anyOf } } });

      expect(response.schemaError).toMatch(/^The tool's output schema could not be checked: .*timed out/);
    }, 60000);

    it('does not check a request for more input', async () => {
      const server = createOverriddenFetch('tools/call', { resultType: 'input_required', requestState: 'abc' });
      const fetch = createOverriddenFetch('tools/list', {
        resultType: 'complete', tools: [{ name: 'echo', inputSchema: { type: 'object' }, outputSchema }], ttlMs: 0, cacheScope: 'private'
      });
      await client.connect(connectArgs(async (url, init) => (String(init?.body).includes('tools/list') ? fetch(url, init) : server(url, init))));
      await client.list('item1');

      expect(await echo('hi')).not.toHaveProperty('schemaError');
    });

    it('returns the reply when the schema itself cannot be read', async () => {
      const response = await replying({ content: [], structuredContent: { n: 'a' } }, { type: 'object', properties: { n: { type: 'nope' } } });

      expect(response.result.structuredContent).toEqual({ n: 'a' });
      expect(response.schemaError).toMatch(/^The tool's output schema could not be checked: /);
    });
  });

  it('refuses a username and password in the URL without repeating them', async () => {
    const config = { transport: 'http' as const, url: 'http://ada:hunter2@mcp.test/mcp', fetch: createLegacyFetch() };

    await expect(client.connect(connectArgs(undefined, { config }))).rejects.toEqual({
      message: 'A username or password in the URL cannot be sent. Use an Authorization header instead.'
    });
    expect(JSON.stringify(events)).not.toContain('hunter2');
  });

  it('says why a server could not be reached', async () => {
    const config = { transport: 'http' as const, url: `http://127.0.0.1:${await unusedPort()}/mcp` };

    await expect(client.connect(connectArgs(undefined, { config }))).rejects.toMatchObject({
      message: expect.stringContaining('ECONNREFUSED')
    });
  });

  it('lists the items that are connected', async () => {
    await client.connect(connectArgs(createLegacyFetch()));

    expect(client.getActiveItemUids()).toEqual(['item1']);
    await client.close('item1');
    expect(client.getActiveItemUids()).toEqual([]);
  });

  it('names a header that cannot be sent without repeating its value', async () => {
    const config = { transport: 'http' as const, url: URL_UNDER_TEST, headers: { Authorization: 'Bearer abc\nsecret' }, fetch: createLegacyFetch() };

    await expect(client.connect(connectArgs(undefined, { config }))).rejects.toEqual({
      message: 'The value of the header "Authorization" cannot be sent. Check it for line breaks and unusual characters.'
    });
    expect(JSON.stringify(events)).not.toContain('secret');
  });

  it('keeps the data of a server error as the server sent it', async () => {
    const data = { status: 'rejected', text: 't', field: 'name' };
    const fetch = legacyWith({ tools: {} }, (message) =>
      message.method === 'tools/call' ? { jsonrpc: '2.0', id: message.id as number, error: { code: -32000, message: 'bad', data } } : null
    );
    await client.connect(connectArgs(fetch));

    const error = await echo('hi').catch((caught) => caught);

    expect(error).toMatchObject({ code: -32000, data });
    expect(error.status).toBeUndefined();
  });

  it('keeps a null the server sent as error data', async () => {
    const fetch = legacyWith({ tools: {} }, (message) =>
      message.method === 'tools/call' ? { jsonrpc: '2.0', id: message.id as number, error: { code: -32000, message: 'bad', data: null } } : null
    );
    await client.connect(connectArgs(fetch));

    const error = await echo('hi').catch((caught) => caught);

    expect(error).toHaveProperty('data', null);
  });

  it('keeps a message that spreading the thrown object would lose', () => {
    const thrown = Object.defineProperty({}, 'message', { value: 'kept' });

    expect({ ...toMcpError(thrown) }).toEqual({ message: 'kept' });
  });

  it('passes through an error that is already plain', () => {
    const plain = { message: 'Not connected' };

    expect(toMcpError(plain)).toBe(plain);
  });

  it('returns an input_required result as received', async () => {
    const fetch = createOverriddenFetch('tools/call', { resultType: 'input_required', requestState: 'abc' });
    await client.connect(connectArgs(fetch));

    const { result } = await echo('hi');

    expect(result).toMatchObject({ resultType: 'input_required', requestState: 'abc' });
  });
});
