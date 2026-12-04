import { execFile, type ChildProcess } from 'node:child_process';
import type { Readable } from 'node:stream';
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
const METHOD_NOT_FOUND = -32601;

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

interface Connection {
  client: Client;
  transport?: Transport;
  collectionUid: string;
  timeout: number;
  pending: Set<{ callId?: string; controller: AbortController }>;
  tools: Map<string, Tool>;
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
  return new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers }, fetch: abortCancelledRequests(fetch) });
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
    // A validator of its own: a shared one would keep the first schema it saw for an `$id`.
    const validate = new AjvJsonSchemaValidator().getValidator(outputSchema);
    const { valid, errorMessage } = validate(result.structuredContent);
    return valid ? undefined : errorMessage;
  } catch (error) {
    return `The tool's output schema could not be checked: ${(error as Error).message}`;
  }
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
    this.#status(itemUid, collectionUid, 'connecting');

    // The client is added once built: it takes handlers that report for this connection.
    const connection = {
      collectionUid,
      timeout,
      pending: new Set(),
      tools: new Map(),
      ready: false,
      stderr: ''
    } as unknown as Connection;
    const report: Report = (channel, payload) => this.#report(itemUid, connection, channel, payload);
    const client = new Client(CLIENT_INFO, {
      versionNegotiation: { mode: 'auto' },
      // Bruno cannot answer a server's request for more input, so the result is returned as received.
      inputRequired: { autoFulfill: false },
      listChanged: this.#listChangedHandlers(report)
    });
    connection.client = client;
    this.#connections.set(itemUid, connection);

    const isSuperseded = () => this.#connections.get(itemUid) !== connection;
    const abandon = async (): Promise<never> => {
      await client.close().catch(() => {});
      throw { message: 'Connection closed' };
    };

    try {
      await previousClosed;
      if (isSuperseded()) await abandon();
      connection.transport = config.transport === 'stdio'
        ? createStdioTransport(config, connection, (text) => report('main:mcp:log', { text }))
        : createHttpTransport(config);
      tapTransport(connection.transport, (entry) => report('main:mcp:message', entry));
      await client.connect(connection.transport, { timeout });
    } catch (error) {
      // A newer connect or a close owns this item now, and caused or outlived the failure.
      if (isSuperseded()) await abandon();
      const details = toConnectionError(error, connection);
      this.#connections.delete(itemUid);
      this.#status(itemUid, collectionUid, 'error', details);
      await killProcessTree(connection.pid);
      await client.close().catch(() => {});
      throw details;
    }

    if (isSuperseded()) await abandon();

    connection.ready = true;
    client.onclose = () => {
      if (!isSuperseded()) this.#forget(itemUid, connection);
    };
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
      fetchList('tools', 'tools', async () => (await client.listTools(undefined, options)).tools),
      fetchList('resources', 'resources', async () => (await client.listResources(undefined, options)).resources),
      fetchList('resources', 'resourceTemplates', async () =>
        (await client.listResourceTemplates(undefined, options)).resourceTemplates
      ),
      fetchList('prompts', 'prompts', async () => (await client.listPrompts(undefined, options)).prompts)
    ]);
    connection.tools = new Map(tools.map((tool) => [tool.name, tool]));
    return { tools, resources, resourceTemplates, prompts, ...(errors.length && { errors }) };
  }

  /**
   * `schemaError` says why the reply does not match the output the tool declares.
   */
  async callTool(itemUid: string, { name, arguments: args }: { name: string; arguments?: Record<string, unknown> }, options?: McpCallOptions) {
    const { outputSchema, ...toolDefinition } = this.#connections.get(itemUid)?.tools.get(name) || {} as Partial<Tool>;
    const response = await this.#call(itemUid, options, (client, requestOptions) =>
      client.callTool({ name, arguments: args }, {
        ...requestOptions,
        // Passed so that arguments the tool wants in headers are sent the first time. The output schema is
        // left out: the SDK would throw away a reply that does not match it.
        ...(toolDefinition.name && { toolDefinition: toolDefinition as Omit<Tool, 'outputSchema'> })
      })
    );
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
    const earlier = this.#closing.get(itemUid)?.done;
    if (!connection) return earlier || Promise.resolve();

    const isConnecting = !connection.ready;
    this.#forget(itemUid, connection);

    const done: Promise<void> = Promise.all([earlier, this.#end(connection, isConnecting)]).then(() => {
      if (this.#closing.get(itemUid)?.done === done) this.#closing.delete(itemUid);
    });
    this.#closing.set(itemUid, { collectionUid: connection.collectionUid, done });
    return done;
  }

  async closeForCollection(collectionUid: string) {
    const itemUids = [...this.#connections, ...this.#closing]
      .filter(([, entry]) => entry.collectionUid === collectionUid)
      .map(([itemUid]) => itemUid);
    await Promise.all([...new Set(itemUids)].map((itemUid) => this.close(itemUid)));
  }

  async closeAll() {
    const itemUids = new Set([...this.#connections.keys(), ...this.#closing.keys()]);
    await Promise.all([...itemUids].map((itemUid) => this.close(itemUid)));
  }

  async #end({ client, transport, pid }: Connection, isConnecting: boolean) {
    await killProcessTree(pid);

    if (isConnecting) {
      // Closing the transport is what stops a connect under way, the SDK's version probe included.
      await transport?.close().catch(() => {});
    } else {
      // Servers may refuse or ignore session termination; closing must not depend on it.
      let timer: ReturnType<typeof setTimeout> | undefined;
      // Only the HTTP transport has a session to end.
      const { terminateSession } = (transport || {}) as Partial<StreamableHTTPClientTransport>;
      await Promise.race([
        terminateSession?.call(transport).catch(() => {}),
        new Promise<void>((resolve) => {
          timer = setTimeout(resolve, SESSION_END_TIMEOUT);
        })
      ]);
      clearTimeout(timer);
    }

    await client.close().catch(() => {});
  }

  async #call<Result>(
    itemUid: string,
    { callId, timeout }: McpCallOptions = {},
    run: (client: Client, options: RequestOptions & { allowInputRequired: true }) => Promise<Result>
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
      });
      return { result, durationMs: Date.now() - startedAt };
    } catch (error) {
      throw toConnectionError(error, connection);
    } finally {
      connection.pending.delete(call);
    }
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
  #report<Channel extends keyof McpEvents>(itemUid: string, connection: Connection, channel: Channel, payload: McpEvents[Channel]) {
    const current = this.#connections.get(itemUid);
    if (!current || current === connection) this.emit(channel, itemUid, connection.collectionUid, payload);
  }

  #status(itemUid: string, collectionUid: string, status: McpStatus, error?: McpError) {
    this.emit('main:mcp:status', itemUid, collectionUid, error ? { status, error } : { status });
  }
}

export { McpClient };
