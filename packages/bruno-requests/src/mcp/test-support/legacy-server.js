// A hand-written pre-2026 MCP server, so tests cover the `initialize` handshake without a second SDK.
// CommonJS because stdio-server.js runs it with plain node.

const echoTool = {
  name: 'echo',
  description: 'Echo text',
  inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] }
};

const handleMessage = (message) => {
  if (message.id === undefined || message.id === null) return null;

  const reply = (result) => ({ jsonrpc: '2.0', id: message.id, result });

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
      return { jsonrpc: '2.0', id: message.id, error: { code: -32601, message: 'Method not found' } };
  }
};

// `override(message)` may return a reply to use instead of the default one.
const createLegacyFetch = (override) => async (url, init = {}) => {
  if ((init.method || 'GET') !== 'POST') return new Response(null, { status: 405 });

  const message = JSON.parse(init.body);
  const reply = override?.(message) || handleMessage(message);
  if (!reply) return new Response(null, { status: 202 });

  return new Response(JSON.stringify(reply), { status: 200, headers: { 'content-type': 'application/json' } });
};

module.exports = { handleMessage, createLegacyFetch };
