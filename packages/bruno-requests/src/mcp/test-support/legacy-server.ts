// A hand-written pre-2026 MCP server, so tests cover the `initialize` handshake without a second SDK.
// stdio-server.ts loads it with plain node, so it keeps to syntax node can strip.

export interface ReceivedMessage {
  id?: string | number | null;
  method?: string;
  params?: { name?: string; cursor?: string; requestId?: string | number; arguments?: Record<string, unknown> };
}

export interface Reply {
  jsonrpc: '2.0';
  id: string | number;
  result?: Record<string, unknown>;
  error?: { code: number; message: string; data?: unknown };
}

export type Override = (message: ReceivedMessage) => Reply | null | undefined;

const echoTool = {
  name: 'echo',
  description: 'Echo text',
  inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] }
};

export const handleMessage = (message: ReceivedMessage): Reply | null => {
  const { id } = message;
  if (id === undefined || id === null) return null;

  const reply = (result: Record<string, unknown>): Reply => ({ jsonrpc: '2.0', id, result });

  switch (message.method) {
    case 'initialize':
      return reply({
        protocolVersion: '2025-06-18',
        capabilities: { tools: {} },
        serverInfo: { name: 'legacy-test', version: '1.0.0' }
      });
    case 'tools/list':
      return reply({ tools: [echoTool] });
    case 'tools/call':
      return reply({ content: [{ type: 'text', text: String(message.params?.arguments?.text) }] });
    default:
      return { jsonrpc: '2.0', id, error: { code: -32601, message: 'Method not found' } };
  }
};

// `override(message)` may return a reply to use instead of the default one.
export const createLegacyFetch = (override?: Override) => async (url: string | URL, init: RequestInit = {}) => {
  if ((init.method || 'GET') !== 'POST') return new Response(null, { status: 405 });

  const message: ReceivedMessage = JSON.parse(init.body as string);
  const reply = override?.(message) || handleMessage(message);
  if (!reply) return new Response(null, { status: 202 });

  return new Response(JSON.stringify(reply), { status: 200, headers: { 'content-type': 'application/json' } });
};
