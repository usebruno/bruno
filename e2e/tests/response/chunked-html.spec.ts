import type { ServerResponse } from 'node:http';
import { test, expect } from '../../playwright';
import { buildCommonLocators, closeAllCollections, createCollection, createRequest, switchToEditorTab } from '../../pages';

test('shows chunked HTML before the response ends', async ({ page, electronApp, createTmpDir }) => {
  const { request, response, codeMirror } = buildCommonLocators(page);
  // Keep the loopback server in Electron to avoid buffering by cross-process HTTP filters.
  const endpoint = await electronApp.evaluateHandle(async () => {
    const http = process.getBuiltinModule('http');
    let current: ServerResponse;
    const server = http.createServer((_req, res) => {
      const first = !current;
      current = res;
      res.writeHead(first ? 404 : 200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.write(first ? '<p>missing</p>' : '<p>first</p>');
    });
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    return {
      server,
      get response() { return current; }
    };
  });
  try {
    const address = await endpoint.evaluate(({ server }) => server.address());
    if (!address || typeof address === 'string') throw new Error('Expected a TCP port');

    await test.step('Create a request to a server that holds the response open', async () => {
      await createCollection(page, 'chunked-html', await createTmpDir('chunked-html'));
      await createRequest(page, 'html', 'chunked-html', { url: `http://127.0.0.1:${address.port}/` });
    });

    const preview = response.htmlPreview();
    await test.step('Cancel a partial error response and release its connection', async () => {
      await request.sendButton().click();
      await expect(preview).toBeVisible();
      await expect(preview).toHaveText('<p>missing</p>');
      await response.cancelRequestButton().click();
      await expect.poll(() => endpoint.evaluate(({ response }) => response.destroyed)).toBe(true);
      await expect(preview).toBeHidden();
      await expect(response.cancelRequestButton()).toBeHidden();
    });

    await test.step('Show incoming markup as text while Cancel is available', async () => {
      await request.sendButton().click();
      await expect(preview).toBeVisible();
      await expect(preview).toHaveText('<p>first</p>');
      await endpoint.evaluate(({ response }) => response.write('\n'.repeat(100) + '<p>second</p>'));
      await expect(preview).toHaveText('<p>first</p> <p>second</p>');
      await expect.poll(() => preview.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
      await expect(response.cancelRequestButton()).toBeVisible();
    });

    await test.step('Show the complete body in the regular viewer', async () => {
      await endpoint.evaluate(({ response }) => { response.end('<p>last</p>'); });
      await expect(response.statusCode()).toContainText('200');
      await expect(preview).toBeHidden();
      await switchToEditorTab(page);
      const editor = codeMirror.within(response.editorContainer());
      await expect.poll(() => editor.evaluate((el: any) => el.CodeMirror.getValue()))
        .toBe('<p>first</p>' + '\n'.repeat(100) + '<p>second</p><p>last</p>');
    });
  } finally {
    await endpoint.evaluate(({ server }) => {
      server.close();
      server.closeAllConnections();
    });
    await endpoint.dispose();
    await closeAllCollections(page);
  }
});
