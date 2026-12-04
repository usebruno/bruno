import { createMcpHandler, McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';

const text = (value: string) => ({ content: [{ type: 'text' as const, text: value }] });

const createServer = () => {
  const server = new McpServer({ name: 'modern-test', version: '1.0.0' });

  server.registerTool('echo', { description: 'Echo text', inputSchema: z.object({ text: z.string() }) }, async (args) =>
    text(args.text)
  );
  server.registerTool('fail', { description: 'Always fails' }, async () => ({ ...text('nope'), isError: true }));
  server.registerTool('slow', { description: 'Never answers' }, async () => new Promise<never>(() => {}));

  server.registerResource('one', 'notes://one', { mimeType: 'text/plain' }, async (uri) => ({
    contents: [{ uri: uri.href, mimeType: 'text/plain', text: 'first note' }]
  }));

  server.registerPrompt('greet', { argsSchema: z.object({ name: z.string() }) }, async ({ name }) => ({
    messages: [{ role: 'user', content: { type: 'text', text: `Greet ${name}` } }]
  }));

  return server;
};

export const createModernFetch = () => {
  const handler = createMcpHandler(createServer);
  return (url: string | URL, init?: RequestInit) => handler.fetch(new Request(url, init));
};
