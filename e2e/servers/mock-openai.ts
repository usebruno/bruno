import { createServer, type IncomingMessage, type ServerResponse } from 'http';
import { once } from 'events';

/** Must match the baseURL in e2e/tests/ai-chat/init-user-data/preferences.json. */
export const MOCK_OPENAI_PORT = 18900;

const drain = (req: IncomingMessage) =>
  new Promise<void>((resolve, reject) => {
    req.on('data', () => {});
    req.on('end', resolve);
    req.on('error', reject);
  });

const writeSse = (res: ServerResponse, content: string) => {
  res.writeHead(200, { 'Content-Type': 'text/event-stream' });
  const chunk = (delta: Record<string, unknown>, finish_reason: string | null = null) =>
    `data: ${JSON.stringify({
      id: 'chatcmpl-e2e',
      choices: [{ index: 0, delta, finish_reason }]
    })}\n\n`;
  res.write(chunk({ role: 'assistant', content: '' }));
  res.write(chunk({ content }));
  res.write(chunk({}, 'stop'));
  res.write('data: [DONE]\n\n');
  res.end();
};

export const startMockOpenAiServer = async (replies: string[]) => {
  let i = 0;
  const server = createServer(async (req, res) => {
    const url = req.url || '';

    if (req.method === 'GET' && url.includes('/models')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ data: [{ id: 'mock-model-1.0' }] }));
      return;
    }

    if (req.method === 'POST' && url.includes('/chat/completions')) {
      await drain(req);
      writeSse(res, replies[Math.min(i++, replies.length - 1)]);
      return;
    }

    res.writeHead(404).end();
  }).listen(MOCK_OPENAI_PORT, '127.0.0.1');

  await once(server, 'listening');

  return {
    close: () => {
      server.closeAllConnections();
      server.close();
    }
  };
};

export type MockOpenAiServer = Awaited<ReturnType<typeof startMockOpenAiServer>>;
