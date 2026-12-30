import * as http from 'http';
import * as path from 'path';
import { test, expect } from '../../../playwright';
import { setSandboxMode, runCollection, validateRunnerResults } from '../../../pages';
import { waitForReadyPage } from '../../../utils';
import { startLocalServer } from '../../../servers';

type LocalServer = Awaited<ReturnType<typeof startLocalServer>>;

/** Replies with the multipart fields and files it received, keyed by part name. */
const echoMultipart: http.RequestListener = (req, res) => {
  const chunks: Buffer[] = [];
  req.on('data', (chunk) => chunks.push(chunk));
  req.on('end', () => {
    const form: Record<string, string> = {};
    const files: Record<string, string> = {};
    const boundary = /boundary=(.+)$/.exec(req.headers['content-type'] ?? '')?.[1];
    const parts = boundary ? Buffer.concat(chunks).toString().split(`--${boundary}`) : [];
    for (const part of parts) {
      const separatorIndex = part.indexOf('\r\n\r\n');
      const name = /name="([^"]*)"/.exec(part)?.[1];
      if (separatorIndex === -1 || !name) continue;
      const value = part.slice(separatorIndex + 4).replace(/\r\n$/, '');
      const target = /filename="/.test(part.slice(0, separatorIndex)) ? files : form;
      target[name] = value;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ form, files }));
  });
};

/** Plain forward HTTP proxy that records the request line of everything it is sent. */
const createForwardProxy = (requestLog: string[]): http.RequestListener => (clientReq, clientRes) => {
  requestLog.push(`${clientReq.method} ${clientReq.url}`);
  const targetUrl = new URL(clientReq.url!);
  const proxyReq = http.request(
    {
      hostname: targetUrl.hostname,
      port: targetUrl.port,
      path: targetUrl.pathname + targetUrl.search,
      method: clientReq.method,
      headers: { ...clientReq.headers, host: targetUrl.host }
    },
    (proxyRes) => {
      clientRes.writeHead(proxyRes.statusCode!, proxyRes.headers);
      proxyRes.pipe(clientRes);
    }
  );
  proxyReq.on('error', () => {
    if (!clientRes.headersSent) clientRes.writeHead(502);
    clientRes.end();
  });
  clientReq.pipe(proxyReq);
};

test.describe('Multipart upload through an HTTP proxy', () => {
  let target: LocalServer;
  let proxy: LocalServer;
  const proxyRequestLog: string[] = [];

  test.beforeAll(async () => {
    target = await startLocalServer(echoMultipart);
    proxy = await startLocalServer(createForwardProxy(proxyRequestLog));
    // Bytes that do not parse as an HTTP request still count as something the proxy was sent. The
    // socket stays open so the response to the request already being forwarded still reaches Bruno.
    proxy.server.on('clientError', (err: NodeJS.ErrnoException) => {
      proxyRequestLog.push(`unparseable request (${err.code})`);
    });
  });

  test.afterAll(() => {
    proxy?.close();
    target?.close();
  });

  test('sends text and file fields intact to an http:// URL, as a single request', async ({ launchElectronApp }) => {
    const app = await launchElectronApp({
      initUserDataPath: path.join(__dirname, 'init-user-data'),
      templateVars: { proxyPort: new URL(proxy.url).port },
      dotEnv: { PROXY_MULTIPART_TARGET_URL: target.url }
    });
    const page = await waitForReadyPage(app);

    await setSandboxMode(page, 'proxy-multipart-test', 'developer');
    await runCollection(page, 'proxy-multipart-test');

    await test.step('Server received the text field and the file', async () => {
      await validateRunnerResults(page, { totalRequests: 1, passed: 1, failed: 0, skipped: 0 });
    });

    await test.step('Proxy saw exactly one request', async () => {
      expect(proxyRequestLog).toEqual([`POST ${target.url}/upload`]);
    });
  });
});
