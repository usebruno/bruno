import { execFile, type ChildProcess } from 'node:child_process';
import type { Readable } from 'node:stream';
import { runInNewContext } from 'node:vm';
import {
  Client,
  StreamableHTTPClientTransport,
  type FetchLike,
  type RequestOptions,
  type Tool,
  type Transport
} from '@modelcontextprotocol/client';
import { AjvJsonSchemaValidator } from '@modelcontextprotocol/client/validators/ajv';
import { DEFAULT_INHERITED_ENV_VARS, StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { tapTransport, type McpMessageEntry } from './message-tap';
import { toMcpError, type McpError } from './mcp-error';
import { abortCancelledRequests } from './abort-cancelled-requests';

const DEFAULT_TIMEOUT = 30000;
const CLIENT_INFO = { name: 'bruno', version: '1.0.0' };

const MAX_STDERR_CHARS = 100000;
const SESSION_END_TIMEOUT = 2000;
const PROBE_EXIT_TIMEOUT = 5000;
const METHOD_NOT_FOUND = -32601;
const SCHEMA_CHECK_TIMEOUT = 1000;
const LOST_CONNECTION_GRACE = 1000;
const LOST_CONNECTION_MESSAGE = 'The server closed the connection';

export interface McpHttpConfig {
  transport: 'http';
  url: string;
  headers?: Record<string, string>;
  fetch?: FetchLike;
}

export interface McpStdioConfig {
  transport: 'stdio';
  command: string;
  args?: string[];
  cwd?: string;
  env?: Record<string, string>;
}

export type McpServerConfig = McpHttpConfig | McpStdioConfig;

type ListKind = 'tools' | 'resources' | 'prompts';
type McpStatus = 'connecting' | 'connected' | 'disconnected' | 'error';

export interface McpEvents {
  'main:mcp:status': { status: McpStatus; error?: McpError };
  'main:mcp:message': McpMessageEntry;
  'main:mcp:log': { text: string };
  'main:mcp:list-changed': { kind: ListKind };
}

export type McpEmit = <Channel extends keyof McpEvents>(
  channel: Channel,
  itemUid: string,
  collectionUid: string,
  payload: McpEvents[Channel]
) => void;

type Report = <Channel extends keyof McpEvents>(channel: Channel, payload: McpEvents[Channel]) => void;

export interface McpCallOptions {
  callId?: string;
  timeout?: number;
}

type CallRequestOptions = RequestOptions & { signal: AbortSignal; timeout: number; allowInputRequired: true };

interface Connection {
  client: Client;
  transport?: Transport;
  collectionUid: string;
  timeout: number;
  pending: Set<{ callId?: string; controller: AbortController }>;
  tools: Map<string, Tool>;
  // Which tools/list was sent last, and which one `tools` comes from.
  toolsRequested: number;
  toolsKept: number;
  // The SDK's own connect, which settles only once its version probe's process has exited.
  attempt?: Promise<unknown>;
  ready: boolean;
  stderr: string;
  pid?: number;
  exitCode?: number;
  spawnError?: Error;
}

// The error fetch raises for a bad header repeats its value, which is often a token.
const assertSendable = (headers: Record<string, string> = {}) => {
  Object.entries(headers).forEach(([name, value]) => {
    try {
      new Headers([[name, value]]);
    } catch {
      throw new Error(`The value of the header "${name}" cannot be sent. Check it for line breaks and unusual characters.`);
    }
  });
};

const createHttpTransport = ({ url, headers, fetch = globalThis.fetch }: McpHttpConfig) => {
  assertSendable(headers);
  const target = new URL(url);
  // The error fetch raises for these repeats the whole URL, password included.
  if (target.username || target.password) {
    throw new Error('A username or password in the URL cannot be sent. Use an Authorization header instead.');
  }
  return new StreamableHTTPClientTransport(target, { requestInit: { headers }, fetch: abortCancelledRequests(fetch) });
};

// Windows ignores the case of variable names. The SDK adds inherited ones in upper case, which would
// otherwise win over a configured `Path`.
const withInheritedSpelling = (env: Record<string, string> = {}) => {
  if (process.platform !== 'win32') return env;
  return Object.fromEntries(Object.entries(env).map(([name, value]) => [
    DEFAULT_INHERITED_ENV_VARS.find((inherited) => inherited === name.toUpperCase()) || name,
    value
  ]));
};

// On Windows a server started through npx and the like is a child of cmd.exe, and ending only cmd.exe
// would leave it running.
const killProcessTree = (pid?: number) => {
  if (process.platform !== 'win32' || !pid) return Promise.resolve();
  return new Promise<void>((resolve) => execFile('taskkill', ['/pid', String(pid), '/T', '/F'], () => resolve()));
};

// Keeps the tail of stderr and the exit code, so a crashed server can be explained.
const createStdioTransport = (
  { command, args, cwd, env }: McpStdioConfig,
  connection: Connection,
  onStderr: (text: string) => void
) => {
  const transport = new StdioClientTransport({ command, args, cwd, env: withInheritedSpelling(env), stderr: 'pipe' });

  // Decoded by the stream, which holds back a character until all of its bytes have arrived.
  const stderr = transport.stderr as Readable;
  stderr.setEncoding('utf8');
  stderr.on('data', (text: string) => {
    connection.stderr = (connection.stderr + text).slice(-MAX_STDERR_CHARS);
    onStderr(text);
  });

  // A second close returns at once while the first is still ending the process, so callers share the first.
  const close = transport.close.bind(transport);
  let closing: Promise<void> | undefined;
  transport.close = () => {
    closing ||= close().finally(() => {
      closing = undefined;
    });
    return closing;
  };

  // Patched on the instance for the same reason as tapTransport. The SDK discards the exit code,
  // so it is read from its child process.
  const start = transport.start.bind(transport);
  transport.start = async () => {
    await start();
    // Kept here because the transport forgets it as soon as it begins to close.
    connection.pid = transport.pid ?? undefined;
    const { _process: child } = transport as unknown as { _process?: ChildProcess };
    child?.once('exit', (code) => {
      connection.pid = undefined;
      connection.exitCode = code ?? undefined;
    });
    // On Windows a command that does not exist is reported here, after cmd.exe has started.
    child?.once('error', (error) => {
      connection.spawnError = error;
    });
  };

  return transport;
};

// Why a reply does not match the output its tool declares. The reply is reported, never withheld.
const findSchemaError = (
  outputSchema: Tool['outputSchema'],
  result: { isError?: boolean; resultType?: unknown; structuredContent?: unknown }
) => {
  if (!outputSchema || result.isError || result.resultType === 'input_required') return undefined;
  if (result.structuredContent === undefined) return 'The tool declares an output schema but returned no structured content';
  try {
    // An asynchronous schema answers with a promise, which would read as a match.
    if ('$async' in outputSchema) throw new Error('asynchronous schemas are not supported');
    // The server chooses the schema, and preparing it or one pattern in it can run for minutes. A vm timeout
    // interrupts both. The validator is new each time: a shared one would keep the first schema it saw for
    // an `$id`.
    const { valid, errorMessage }: { valid: boolean; errorMessage?: string } = runInNewContext(
      'check()',
      { check: () => new AjvJsonSchemaValidator().getValidator(outputSchema)(result.structuredContent) },
      { timeout: SCHEMA_CHECK_TIMEOUT }
    );
    return valid ? undefined : errorMessage;
  } catch (error) {
    return `The tool's output schema could not be checked: ${(error as Error).message}`;
  }
};

// Waits for `work` to succeed or fail, but no longer than `timeout`.
const settledWithin = async (work: Promise<unknown> | undefined, timeout: number) => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    work?.catch(() => {}),
    new Promise<void>((resolve) => {
      timer = setTimeout(resolve, timeout);
    })
  ]);
  clearTimeout(timer);
};

const toConnectionError = (error: unknown, { exitCode, stderr, spawnError }: Connection): McpError => ({
  ...toMcpError(error),
  ...(spawnError && { message: spawnError.message }),
  ...(exitCode !== undefined && { exitCode }),
  ...(stderr && { stderr })
});

/**
 * Connections to MCP servers, one per request item.
 * `emit(channel, itemUid, collectionUid, payload)` receives status and traffic events.
 */
class McpClient {
  #connections = new Map<string, Connection>();
  // Connections being ended, so that a later close waits for them too.
  #closing = new Map<string, { collectionUid: string; done: Promise<void> }>();
  emit: McpEmit;

  constructor(emit: McpEmit) {
    this.emit = emit;
  }

  async connect({ itemUid, collectionUid, config, timeout = DEFAULT_TIMEOUT }: {
    itemUid: string;
    collectionUid: string;
    config: McpServerConfig;
    timeout?: number;
  }) {
    // Closing forgets the previous connection at once, so the new one owns the item before anything is awaited.
    const previousClosed = this.close(itemUid);

    // The client is added once built: it takes handlers that report for this connection.
    const record: Omit<Connection, 'client'> = {
      collectionUid,
      timeout,
      pending: new Set(),
      tools: new Map(),
      toolsRequested: 0,
      toolsKept: 0,
      ready: false,
      stderr: ''
    };
    const report: Report = (channel, payload) => this.#report(itemUid, record, channel, payload);
    const client = new Client(CLIENT_INFO, {
      versionNegotiation: { mode: 'auto' },
      // Bruno cannot answer a server's request for more input, so the result is returned as received.
      inputRequired: { autoFulfill: false },
      listChanged: this.#listChangedHandlers(report)
    });
    const connection: Connection = Object.assign(record, { client });
    this.#connections.set(itemUid, connection);
    // Told once the connection can be found, so that whoever hears of it can close it.
    this.#status(itemUid, collectionUid, 'connecting');

    const isSuperseded = () => this.#connections.get(itemUid) !== connection;
    const abandon = async (): Promise<never> => {
      await client.close().catch(() => {});
      throw { message: 'Connection closed' };
    };

    // Watched from before the connect: a server can go while it is under way, and the SDK then either
    // reports success or never settles.
    let isLost = false;
    const lost = new Promise<never>((_, reject) => {
      client.onclose = () => {
        if (connection.ready) {
          if (!isSuperseded()) this.#forget(itemUid, connection);
          return;
        }
        isLost = true;
        // A failing connect usually says why by itself, so it is given the chance to.
        setTimeout(() => reject(new Error(LOST_CONNECTION_MESSAGE)), LOST_CONNECTION_GRACE);
      };
    });
    lost.catch(() => {});

    try {
      await previousClosed;
      if (isSuperseded()) await abandon();
      connection.transport = config.transport === 'stdio'
        ? createStdioTransport(config, connection, (text) => report('main:mcp:log', { text }))
        : createHttpTransport(config);
      tapTransport(connection.transport, (entry) => report('main:mcp:message', entry));
      connection.attempt = client.connect(connection.transport, { timeout });
      await Promise.race([connection.attempt, lost]);
      if (isLost) throw new Error(LOST_CONNECTION_MESSAGE);
    } catch (error) {
      // A newer connect or a close owns this item now, and caused or outlived the failure.
      if (isSuperseded()) await abandon();
      const details = toConnectionError(error, connection);
      this.#connections.delete(itemUid);
      this.#status(itemUid, collectionUid, 'error', details);
      await this.#trackClosing(itemUid, connection, this.#end(connection, true));
      throw details;
    }

    if (isSuperseded()) await abandon();

    connection.ready = true;
    this.#status(itemUid, collectionUid, 'connected');

    return {
      era: client.getProtocolEra(),
      protocolVersion: client.getNegotiatedProtocolVersion(),
      serverInfo: client.getServerVersion(),
      capabilities: client.getServerCapabilities(),
      instructions: client.getInstructions()
    };
  }

  /**
   * Everything the server offers. A list that fails is left empty and described in `errors`.
   */
  async list(itemUid: string) {
    const connection = this.#get(itemUid);
    const { client, timeout } = connection;
    const capabilities = client.getServerCapabilities() || {};
    const errors: (McpError & { kind: string })[] = [];
    const options: RequestOptions & { cacheMode: 'bypass' } = { timeout, cacheMode: 'bypass' };
    const fetchList = async <Item>(
      capability: ListKind,
      kind: string,
      request: () => Promise<Item[]>
    ): Promise<Item[]> => {
      if (!capabilities[capability]) return [];
      try {
        return await request();
      } catch (error) {
        // A server may advertise resources without implementing templates, for example.
        if ((error as { code?: unknown })?.code !== METHOD_NOT_FOUND) errors.push({ kind, ...toMcpError(error) });
        return [];
      }
    };

    const [tools, resources, resourceTemplates, prompts] = await Promise.all([
      fetchList('tools', 'tools', () => this.#listTools(connection, options)),
      fetchList('resources', 'resources', async () => (await client.listResources(undefined, options)).resources),
      fetchList('resources', 'resourceTemplates', async () =>
        (await client.listResourceTemplates(undefined, options)).resourceTemplates
      ),
      fetchList('prompts', 'prompts', async () => (await client.listPrompts(undefined, options)).prompts)
    ]);
    return { tools, resources, resourceTemplates, prompts, ...(errors.length && { errors }) };
  }

  /**
   * `schemaError` says why the reply does not match the output the tool declares.
   */
  async callTool(itemUid: string, { name, arguments: args }: { name: string; arguments?: Record<string, unknown> }, options?: McpCallOptions) {
    let outputSchema: Tool['outputSchema'];
    const response = await this.#call(itemUid, options, async (client, requestOptions, connection) => {
      const timeout = connection.tools.has(name)
        ? requestOptions.timeout
        : await this.#findTools(connection, requestOptions);
      const { outputSchema: declared, ...toolDefinition } = connection.tools.get(name) || {} as Partial<Tool>;
      outputSchema = declared;

      return client.callTool({ name, arguments: args }, {
        ...requestOptions,
        timeout,
        // Passed so that arguments the tool wants in headers are sent the first time. The output schema is
        // left out: the SDK would throw away a reply that does not match it.
        ...(toolDefinition.name && { toolDefinition: toolDefinition as Omit<Tool, 'outputSchema'> })
      });
    });
    const schemaError = findSchemaError(outputSchema, response.result);
    return { ...response, ...(schemaError && { schemaError }) };
  }

  readResource(itemUid: string, { uri }: { uri: string }, options?: McpCallOptions) {
    return this.#call(itemUid, options, (client, requestOptions) =>
      client.readResource({ uri }, { ...requestOptions, cacheMode: 'bypass' })
    );
  }

  getPrompt(itemUid: string, { name, arguments: args }: { name: string; arguments?: Record<string, string> }, options?: McpCallOptions) {
    return this.#call(itemUid, options, (client, requestOptions) =>
      client.getPrompt({ name, arguments: args }, requestOptions)
    );
  }

  cancel(itemUid: string, callId?: string) {
    this.#connections.get(itemUid)?.pending.forEach((call) => {
      if (call.callId === callId) call.controller.abort(new Error('Cancelled by user'));
    });
  }

  isConnected(itemUid: string) {
    return Boolean(this.#connections.get(itemUid)?.ready);
  }

  getActiveItemUids() {
    return [...this.#connections.keys()].filter((itemUid) => this.isConnected(itemUid));
  }

  close(itemUid: string): Promise<void> {
    const connection = this.#connections.get(itemUid);
    if (!connection) return this.#closing.get(itemUid)?.done || Promise.resolve();

    const isConnecting = !connection.ready;
    this.#forget(itemUid, connection);
    const ended = this.#end(connection, isConnecting);
    // A connect cut short is waited for, so that no process of it is left when this resolves.
    const ending = isConnecting ? ended.then(() => settledWithin(connection.attempt, PROBE_EXIT_TIMEOUT)) : ended;
    return this.#trackClosing(itemUid, connection, ending);
  }

  async closeForCollection(collectionUid: string) {
    const isIts = ([, entry]: [string, { collectionUid: string }]) => entry.collectionUid === collectionUid;
    const closing = [...this.#connections].filter(isIts).map(([itemUid]) => this.close(itemUid));
    // Awaited as they are: closing by item would end a newer connection of another collection.
    const underWay = [...this.#closing].filter(isIts).map(([, { done }]) => done);
    await Promise.all([...closing, ...underWay]);
  }

  async closeAll() {
    const itemUids = new Set([...this.#connections.keys(), ...this.#closing.keys()]);
    await Promise.all([...itemUids].map((itemUid) => this.close(itemUid)));
  }

  #trackClosing(itemUid: string, { collectionUid }: Connection, ending: Promise<void>) {
    const done: Promise<void> = Promise.all([this.#closing.get(itemUid)?.done, ending]).then(() => {
      if (this.#closing.get(itemUid)?.done === done) this.#closing.delete(itemUid);
    });
    this.#closing.set(itemUid, { collectionUid, done });
    return done;
  }

  async #end({ client, transport, pid }: Connection, isConnecting: boolean) {
    await killProcessTree(pid);

    if (isConnecting) {
      // Closing the transport is what stops a connect under way, the SDK's version probe included.
      await transport?.close().catch(() => {});
    } else {
      // Servers may refuse or ignore session termination; closing must not depend on it.
      // Only the HTTP transport has a session to end.
      const ended = transport instanceof StreamableHTTPClientTransport ? transport.terminateSession() : undefined;
      await settledWithin(ended, SESSION_END_TIMEOUT);
    }

    await client.close().catch(() => {});
  }

  async #call<Result>(
    itemUid: string,
    { callId, timeout }: McpCallOptions = {},
    run: (client: Client, options: CallRequestOptions, connection: Connection) => Promise<Result>
  ) {
    const connection = this.#get(itemUid);
    // Held as its own record: ids are the caller's, and two calls may share one or have none.
    const call = { callId, controller: new AbortController() };
    connection.pending.add(call);
    const startedAt = Date.now();

    try {
      const result = await run(connection.client, {
        signal: call.controller.signal,
        timeout: timeout ?? connection.timeout,
        allowInputRequired: true
      }, connection);
      return { result, durationMs: Date.now() - startedAt };
    } catch (error) {
      throw toConnectionError(error, connection);
    } finally {
      connection.pending.delete(call);
    }
  }

  // Keeps what the server says of its tools, for header arguments and output checks. A request that fails
  // or is overtaken by a later one changes nothing.
  async #listTools(connection: Connection, options: RequestOptions) {
    const request = ++connection.toolsRequested;
    const { tools } = await connection.client.listTools(undefined, { ...options, cacheMode: 'bypass' });
    if (request > connection.toolsKept) {
      connection.toolsKept = request;
      connection.tools = new Map(tools.map((tool) => [tool.name, tool]));
    }
    return tools;
  }

  // Lists the tools ahead of a call, within the call's own time limit, and returns what is left of it.
  // Without a definition the SDK may fetch one itself and then discard a reply that does not match it. A
  // tool that cannot be found for any other reason is called as it is.
  async #findTools(connection: Connection, options: CallRequestOptions) {
    const startedAt = performance.now();
    // The SDK gives each request, and so each page, the whole timeout. This limit covers them all. It is a
    // timer of its own: `AbortSignal.timeout` refuses a fraction, which a setting can hold.
    const limit = new AbortController();
    const timer = setTimeout(() => limit.abort(), options.timeout);
    await this.#listTools(connection, { ...options, signal: AbortSignal.any([options.signal, limit.signal]) }).catch(() => {});
    clearTimeout(timer);

    const left = options.timeout - (performance.now() - startedAt);
    if (limit.signal.aborted || left <= 0) throw { message: 'Request timed out', code: 'REQUEST_TIMEOUT' };
    return left;
  }

  // The SDK only listens for the kinds the server says can change.
  #listChangedHandlers(report: Report) {
    const handler = (kind: ListKind) => ({ autoRefresh: false, onChanged: () => report('main:mcp:list-changed', { kind }) });
    return { tools: handler('tools'), resources: handler('resources'), prompts: handler('prompts') };
  }

  #get(itemUid: string) {
    const connection = this.#connections.get(itemUid);
    if (!connection?.ready) throw { message: 'Not connected' };
    return connection;
  }

  #forget(itemUid: string, connection: Connection) {
    this.#connections.delete(itemUid);
    connection.pending.forEach((call) => call.controller.abort(new Error('Connection closed')));
    connection.ready = false;
    this.#status(itemUid, connection.collectionUid, 'disconnected');
  }

  // A replaced connection says nothing more: what it reports would pass for the new one's.
  #report<Channel extends keyof McpEvents>(
    itemUid: string,
    connection: Pick<Connection, 'collectionUid'>,
    channel: Channel,
    payload: McpEvents[Channel]
  ) {
    const current = this.#connections.get(itemUid);
    if (!current || current === connection) this.#send(channel, itemUid, connection.collectionUid, payload);
  }

  #status(itemUid: string, collectionUid: string, status: McpStatus, error?: McpError) {
    this.#send('main:mcp:status', itemUid, collectionUid, error ? { status, error } : { status });
  }

  // Reporting must never stop a connection from being made or torn down.
  #send<Channel extends keyof McpEvents>(channel: Channel, itemUid: string, collectionUid: string, payload: McpEvents[Channel]) {
    try {
      this.emit(channel, itemUid, collectionUid, payload);
    } catch (error) {
      console.error(error);
    }
  }
}

export { McpClient };
