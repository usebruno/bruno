import { execFile } from 'node:child_process';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { DEFAULT_INHERITED_ENV_VARS, StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { tapTransport } from './message-tap';
import { toMcpError } from './mcp-error';

const DEFAULT_TIMEOUT = 30000;
const CLIENT_INFO = { name: 'bruno', version: '1.0.0' };

const MAX_STDERR_CHARS = 100000;
const SESSION_END_TIMEOUT = 2000;
const METHOD_NOT_FOUND = -32601;

// The error fetch raises for a bad header repeats its value, which is often a token.
const assertSendable = (headers = {}) => {
  Object.entries(headers).forEach(([name, value]) => {
    try {
      new Headers([[name, value]]);
    } catch {
      throw new Error(`The value of the header "${name}" cannot be sent. Check it for line breaks and unusual characters.`);
    }
  });
};

const createHttpTransport = ({ url, headers, fetch }) => {
  assertSendable(headers);
  return new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers }, fetch });
};

// Windows ignores the case of variable names. The SDK adds inherited ones in upper case, which would
// otherwise win over a configured `Path`.
const withInheritedSpelling = (env = {}) => {
  if (process.platform !== 'win32') return env;
  return Object.fromEntries(Object.entries(env).map(([name, value]) => [
    DEFAULT_INHERITED_ENV_VARS.find((inherited) => inherited === name.toUpperCase()) || name,
    value
  ]));
};

// On Windows a server started through npx and the like is a child of cmd.exe, and ending only cmd.exe
// would leave it running.
const killProcessTree = (pid) => {
  if (process.platform !== 'win32' || !pid) return Promise.resolve();
  return new Promise((resolve) => execFile('taskkill', ['/pid', String(pid), '/T', '/F'], () => resolve()));
};

// Keeps the tail of stderr and the exit code, so a crashed server can be explained.
const createStdioTransport = ({ command, args, cwd, env }, connection, onStderr) => {
  const transport = new StdioClientTransport({ command, args, cwd, env: withInheritedSpelling(env), stderr: 'pipe' });

  // Decoded by the stream, which holds back a character until all of its bytes have arrived.
  transport.stderr.setEncoding('utf8');
  transport.stderr.on('data', (text) => {
    connection.stderr = (connection.stderr + text).slice(-MAX_STDERR_CHARS);
    onStderr(text);
  });

  // Patched on the instance for the same reason as tapTransport. The SDK discards the exit code,
  // so it is read from its child process.
  const start = transport.start.bind(transport);
  transport.start = async () => {
    await start();
    // Kept here because the transport forgets it as soon as it begins to close.
    connection.pid = transport.pid;
    transport._process?.once('exit', (code) => {
      connection.pid = undefined;
      connection.exitCode = code ?? undefined;
    });
    // On Windows a command that does not exist is reported here, after cmd.exe has started.
    transport._process?.once('error', (error) => {
      connection.spawnError = error;
    });
  };

  return transport;
};

const toConnectionError = (error, { exitCode, stderr, spawnError }) => ({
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
  #connections = new Map();
  // Connections being ended, so that a later close waits for them too.
  #closing = new Map();

  constructor(emit) {
    this.emit = emit;
  }

  async connect({ itemUid, collectionUid, config, timeout = DEFAULT_TIMEOUT }) {
    // Closing forgets the previous connection at once, so the new one owns the item before anything is awaited.
    const previousClosed = this.close(itemUid);
    this.#status(itemUid, collectionUid, 'connecting');

    const connection = { collectionUid, timeout, pending: new Set(), toolDefinitions: new Map(), ready: false, stderr: '' };
    const report = (channel, payload) => this.#report(itemUid, connection, channel, payload);
    const client = new Client(CLIENT_INFO, {
      versionNegotiation: { mode: 'auto' },
      // Bruno cannot answer a server's request for more input, so the result is returned as received.
      inputRequired: { autoFulfill: false },
      listChanged: this.#listChangedHandlers(report)
    });
    connection.client = client;
    this.#connections.set(itemUid, connection);

    const isSuperseded = () => this.#connections.get(itemUid) !== connection;
    const abandon = async () => {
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
  async list(itemUid) {
    const connection = this.#get(itemUid);
    const { client, timeout } = connection;
    const capabilities = client.getServerCapabilities() || {};
    const errors = [];
    const fetchList = async (capability, method, kind) => {
      if (!capabilities[capability]) return [];
      try {
        return (await client[method](undefined, { timeout, cacheMode: 'bypass' }))[kind];
      } catch (error) {
        // A server may advertise resources without implementing templates, for example.
        if (error?.code !== METHOD_NOT_FOUND) errors.push({ kind, ...toMcpError(error) });
        return [];
      }
    };

    const [tools, resources, resourceTemplates, prompts] = await Promise.all([
      fetchList('tools', 'listTools', 'tools'),
      fetchList('resources', 'listResources', 'resources'),
      fetchList('resources', 'listResourceTemplates', 'resourceTemplates'),
      fetchList('prompts', 'listPrompts', 'prompts')
    ]);
    // Passed with each call, so that arguments a tool wants in headers are sent the first time. The output
    // schema is left out: the SDK throws away a reply that does not match it, and Bruno shows what came back.
    connection.toolDefinitions = new Map(tools.map(({ outputSchema, ...definition }) => [definition.name, definition]));
    return { tools, resources, resourceTemplates, prompts, ...(errors.length && { errors }) };
  }

  callTool(itemUid, { name, arguments: args }, options) {
    const toolDefinition = this.#connections.get(itemUid)?.toolDefinitions.get(name);
    return this.#call(itemUid, options, (client, requestOptions) =>
      client.callTool({ name, arguments: args }, { ...requestOptions, ...(toolDefinition && { toolDefinition }) })
    );
  }

  readResource(itemUid, { uri }, options) {
    return this.#call(itemUid, options, (client, requestOptions) =>
      client.readResource({ uri }, { ...requestOptions, cacheMode: 'bypass' })
    );
  }

  getPrompt(itemUid, { name, arguments: args }, options) {
    return this.#call(itemUid, options, (client, requestOptions) =>
      client.getPrompt({ name, arguments: args }, requestOptions)
    );
  }

  cancel(itemUid, callId) {
    this.#connections.get(itemUid)?.pending.forEach((call) => {
      if (call.callId === callId) call.controller.abort(new Error('Cancelled by user'));
    });
  }

  isConnected(itemUid) {
    return Boolean(this.#connections.get(itemUid)?.ready);
  }

  getActiveItemUids() {
    return [...this.#connections.keys()].filter((itemUid) => this.isConnected(itemUid));
  }

  close(itemUid) {
    const connection = this.#connections.get(itemUid);
    const earlier = this.#closing.get(itemUid)?.done;
    if (!connection) return earlier || Promise.resolve();

    const isConnecting = !connection.ready;
    this.#forget(itemUid, connection);

    const done = Promise.all([earlier, this.#end(connection, isConnecting)]).then(() => {
      if (this.#closing.get(itemUid)?.done === done) this.#closing.delete(itemUid);
    });
    this.#closing.set(itemUid, { collectionUid: connection.collectionUid, done });
    return done;
  }

  async closeForCollection(collectionUid) {
    const itemUids = [...this.#connections, ...this.#closing]
      .filter(([, entry]) => entry.collectionUid === collectionUid)
      .map(([itemUid]) => itemUid);
    await Promise.all([...new Set(itemUids)].map((itemUid) => this.close(itemUid)));
  }

  async closeAll() {
    const itemUids = new Set([...this.#connections.keys(), ...this.#closing.keys()]);
    await Promise.all([...itemUids].map((itemUid) => this.close(itemUid)));
  }

  async #end({ client, transport, pid }, isConnecting) {
    await killProcessTree(pid);

    if (isConnecting) {
      // Closing the transport is what stops a connect under way, the SDK's version probe included.
      await transport?.close().catch(() => {});
    } else {
      // Servers may refuse or ignore session termination; closing must not depend on it.
      let timer;
      await Promise.race([
        transport?.terminateSession?.().catch(() => {}),
        new Promise((resolve) => {
          timer = setTimeout(resolve, SESSION_END_TIMEOUT);
        })
      ]);
      clearTimeout(timer);
    }

    await client.close().catch(() => {});
  }

  async #call(itemUid, { callId, timeout } = {}, run) {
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
  #listChangedHandlers(report) {
    return Object.fromEntries(['tools', 'resources', 'prompts'].map((kind) => [
      kind,
      { autoRefresh: false, onChanged: () => report('main:mcp:list-changed', { kind }) }
    ]));
  }

  #get(itemUid) {
    const connection = this.#connections.get(itemUid);
    if (!connection?.ready) throw { message: 'Not connected' };
    return connection;
  }

  #forget(itemUid, connection) {
    this.#connections.delete(itemUid);
    connection.pending.forEach((call) => call.controller.abort(new Error('Connection closed')));
    connection.ready = false;
    this.#status(itemUid, connection.collectionUid, 'disconnected');
  }

  // A replaced connection says nothing more: what it reports would pass for the new one's.
  #report(itemUid, connection, channel, payload) {
    const current = this.#connections.get(itemUid);
    if (!current || current === connection) this.emit(channel, itemUid, connection.collectionUid, payload);
  }

  #status(itemUid, collectionUid, status, error) {
    this.emit('main:mcp:status', itemUid, collectionUid, error ? { status, error } : { status });
  }
}

export { McpClient };
