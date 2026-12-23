import { test, expect, ElectronApplication } from '../../playwright';
import {
  createCollection,
  createRequest,
  openRequest,
  setAppCode,
  previewApp,
  saveRequest,
  selectRequestBodyMode,
  evalInActiveAppGuest as guestEval,
  waitForAppGuestReady as waitForGuestReady,
  clickActiveAppGuestButton,
  closeAllCollections,
  openCollectionFromDialog
} from '../../pages';

const guestResult = (page, electronApp: ElectronApplication) =>
  guestEval(page, electronApp, `document.getElementById('out') && document.getElementById('out').getAttribute('data-result')`);

// A fragment app exposing helpers the host-side test can invoke in the guest.
// It echoes the resolved `q` field from the response body into `#out[data-result]`.
const CTX_APP = `
<div id="out" data-result="pending">pending</div>
<script>
  window.__send = function (options) {
    document.getElementById('out').setAttribute('data-result', 'sending');
    return bru.ctx.submitRequest(options)
      .then(function (res) {
        var d = res && res.data;
        if (typeof d === 'string') { try { d = JSON.parse(d); } catch (e) {} }
        var q = (d && d.q) ? d.q : '(none)';
        document.getElementById('out').setAttribute('data-result', String(q));
      })
      .catch(function (e) {
        document.getElementById('out').setAttribute('data-result', 'ERR:' + (e && e.message));
      });
  };
  window.__setVar = function (k, v) { bru.ctx.variables.runtime.set(k, v); };
  window.__log = function () { bru.ctx.log('hello from app', 42); return 'logged'; };
</script>`;

// POST to the echo endpoint with a templated JSON body so an overridden `q`
// runtime variable round-trips back in the response. (Uses /api/echo/json,
// the same endpoint the rest of the suite relies on.)
const ECHO_JSON_URL = 'http://localhost:8081/api/echo/json';

// Set the JSON request body via the CodeMirror API — typing `{{q}}` would trip
// auto-close-bracket handling.
const setJsonBodyWithVar = async (page) => {
  await selectRequestBodyMode(page, 'JSON');
  const editor = page.getByTestId('request-body-editor').locator('.CodeMirror').first();
  await editor.waitFor({ state: 'visible' });
  await editor.evaluate((el) => {
    const cm = (el as any).CodeMirror;
    if (cm) cm.setValue('{"q":"{{q}}"}');
  });
};

const LEVELS_COLLECTION = 'apps-ctx-levels';
const REQUEST_PROBE = 'request-ctx-probe';
const COLLECTION_PROBE = 'collection-ctx-probe';

const REQUEST_LEVEL_API_ERRORS = [
  'bru.ctx.collection: undefined = undefined',
  'bru.ctx.onCollectionChange: undefined = undefined',
  'bru.ctx.listRequests: undefined = undefined',
  'bru.ctx.runRequest: undefined = undefined',
  'listRequests() error: bru.ctx.listRequests is not a function',
  'runRequest() error: bru.ctx.runRequest is not a function'
].join('\n');

const COLLECTION_LEVEL_API_LINES = [
  'onCollectionChange: null',
  'listRequests type: function',
  'runRequest type: function',
  'listRequests() count: 1',
  `first: GET ${REQUEST_PROBE}`
].join('\n');

const REQUEST_API_LINES = [
  'http: object',
  'http.response: null',
  'http.onResponseChange: null',
  'assertions: array(0)',
  'tests: array(0)',
  'onAssertionsChange: null',
  'onTestsChange: null',
  'submitRequest: function'
].join('\n');

const PREVIEW_TEXT = `document.getElementById('out') && document.getElementById('out').textContent`;

const expectSharedApiPreview = (text: string) => {
  const lines = text.split('\n');
  expect(lines).toContain('onInit ran: yes');
  expect(lines).toContain('theme: object');
  expect(['light', 'dark']).toContain(lines.find((line) => line.startsWith('theme.mode: '))?.replace('theme.mode: ', ''));
  expect(lines).toContain('theme.config: object');
  expect(lines).toContain('variables.resolved: object');
  expect(lines).toContain('runtime.set: function');
  expect(lines).toContain('log: function');
  expect(lines).toContain('onThemeChange: null');
  expect(lines).toContain('onVariablesChange: null');
};

test.describe('Apps - ctx API', () => {
  test.afterEach(async ({ page }) => {
    await closeAllCollections(page);
  });
  test('exposes the full ctx surface inside the guest', async ({ page, electronApp, createTmpDir }) => {
    const collectionPath = await createTmpDir('apps-ctx-surface');
    await createCollection(page, 'apps-ctx', collectionPath);
    await createRequest(page, 'ctx-req', 'apps-ctx', { url: 'http://localhost:8081/api/echo/anything/x' });
    await openRequest(page, 'apps-ctx', 'ctx-req', { persist: true });

    await setAppCode(page, CTX_APP);
    await previewApp(page);
    await waitForGuestReady(page, electronApp);

    const raw = await guestEval(
      page,
      electronApp,
      `JSON.stringify({
        ctx: typeof window.bru.ctx,
        submitRequest: typeof window.bru.ctx.submitRequest,
        runtimeSet: typeof window.bru.ctx.variables.runtime.set,
        log: typeof window.bru.ctx.log,
        resolvedVariablesIsObject: !!(window.bru.ctx.variables.resolved && typeof window.bru.ctx.variables.resolved === 'object'),
        hooks: ['onThemeChange','onAssertionsChange','onTestsChange','onVariablesChange'].filter(function (k) { return k in window.bru.ctx; }),
        httpHook: typeof window.bru.ctx.http.onResponseChange
      })`
    );
    const surface = JSON.parse(raw as string);

    expect(surface.ctx).toBe('object');
    expect(surface.submitRequest).toBe('function');
    expect(surface.runtimeSet).toBe('function');
    expect(surface.log).toBe('function');
    expect(surface.resolvedVariablesIsObject).toBe(true);
    expect(surface.hooks).toEqual(['onThemeChange', 'onAssertionsChange', 'onTestsChange', 'onVariablesChange']);
    expect(surface.httpHook).toBe('object');
  });

  test('bru.ctx.theme is applied to the guest document', async ({ page, electronApp, createTmpDir }) => {
    const collectionPath = await createTmpDir('apps-ctx-theme');
    await createCollection(page, 'apps-theme', collectionPath);
    await createRequest(page, 'theme-req', 'apps-theme', { url: 'http://localhost:8081/api/echo/anything/x' });
    await openRequest(page, 'apps-theme', 'theme-req', { persist: true });

    await setAppCode(page, CTX_APP);
    await previewApp(page);
    await waitForGuestReady(page, electronApp);

    const raw = await guestEval(
      page,
      electronApp,
      `JSON.stringify({
        name: window.bru.ctx.theme.name,
        mode: window.bru.ctx.theme.mode,
        hasConfig: !!(window.bru.ctx.theme.config && typeof window.bru.ctx.theme.config === 'object'),
        bodyClass: document.body.className
      })`
    );
    const { name, mode, hasConfig, bodyClass } = JSON.parse(raw as string);
    expect(typeof name).toBe('string');
    expect(['light', 'dark']).toContain(mode);
    expect(hasConfig).toBe(true);
    expect(bodyClass).toContain(mode);
  });

  test('bru.ctx.log is callable without throwing', async ({ page, electronApp, createTmpDir }) => {
    const collectionPath = await createTmpDir('apps-ctx-log');
    await createCollection(page, 'apps-log', collectionPath);
    await createRequest(page, 'log-req', 'apps-log', { url: 'http://localhost:8081/api/echo/anything/x' });
    await openRequest(page, 'apps-log', 'log-req', { persist: true });

    await setAppCode(page, CTX_APP);
    await previewApp(page);
    await waitForGuestReady(page, electronApp);

    const result = await guestEval(page, electronApp, 'window.__log()');
    expect(result).toBe('logged');
  });

  test('bru.ctx.submitRequest sends the request and resolves with the response', async ({ page, electronApp, createTmpDir }) => {
    const collectionPath = await createTmpDir('apps-ctx-send');
    await createCollection(page, 'apps-send', collectionPath);
    await createRequest(page, 'send-req', 'apps-send', { method: 'POST', url: ECHO_JSON_URL });
    await openRequest(page, 'apps-send', 'send-req', { persist: true });

    await setJsonBodyWithVar(page);
    await setAppCode(page, CTX_APP);
    await saveRequest(page);
    await previewApp(page);
    await waitForGuestReady(page, electronApp);

    await test.step('runtimeVariables override the request body', async () => {
      await guestEval(page, electronApp, `void window.__send({ runtimeVariables: { q: 'reflectme' } })`);
      await expect.poll(() => guestResult(page, electronApp), { timeout: 15000 }).toBe('reflectme');
    });

    await test.step('a subsequent runtimeVariables override is honoured', async () => {
      await guestEval(page, electronApp, `void window.__send({ runtimeVariables: { q: 'viaExplicit' } })`);
      await expect.poll(() => guestResult(page, electronApp), { timeout: 15000 }).toBe('viaExplicit');
    });
  });

  test('bru.ctx.variables.runtime.set persists for subsequent sends', async ({ page, electronApp, createTmpDir }) => {
    const collectionPath = await createTmpDir('apps-ctx-setvar');
    await createCollection(page, 'apps-setvar', collectionPath);
    await createRequest(page, 'setvar-req', 'apps-setvar', { method: 'POST', url: ECHO_JSON_URL });
    await openRequest(page, 'apps-setvar', 'setvar-req', { persist: true });

    await setJsonBodyWithVar(page);
    await setAppCode(page, CTX_APP);
    await saveRequest(page);
    await previewApp(page);
    await waitForGuestReady(page, electronApp);

    await guestEval(page, electronApp, `window.__setVar('q', 'viaSet')`);
    // Wait for the variable to round-trip back into the guest's bru.ctx.variables.resolved
    // (host dispatch → store update → AppView re-render → variables push) rather
    // than guessing with a fixed timeout, then send with no override.
    await expect
      .poll(() => guestEval(page, electronApp, `window.bru && window.bru.ctx.variables.resolved && window.bru.ctx.variables.resolved.q`), { timeout: 15000 })
      .toBe('viaSet');
    await guestEval(page, electronApp, 'void window.__send()');
    await expect.poll(() => guestResult(page, electronApp), { timeout: 15000 }).toBe('viaSet');
  });

  test('the ctx bootstrap and user code are injected into the webview source', async ({ page, electronApp, createTmpDir }) => {
    const collectionPath = await createTmpDir('apps-ctx-bootstrap');
    await createCollection(page, 'apps-boot', collectionPath);
    await createRequest(page, 'boot-req', 'apps-boot', { url: 'http://localhost:8081/api/echo/anything/x' });
    await openRequest(page, 'apps-boot', 'boot-req', { persist: true });

    await setAppCode(page, CTX_APP);
    await previewApp(page);
    await waitForGuestReady(page, electronApp);

    // Read the document from the guest itself: the `bruno-app://` scheme is
    // internal to Electron, so the test runner cannot fetch the URL.
    const html = await guestEval(page, electronApp, 'document.documentElement.outerHTML');
    // ctx API surface is present in the injected bootstrap
    expect(html).toContain('window.bru');
    expect(html).toContain('submitRequest');
    expect(html).toContain('__brunoReceive');
    // user code is present
    expect(html).toContain('window.__send');
    expect(html).toContain('window.__log');
  });

  test('TC-6032: Verify given app apis are not available at request level', { tag: '@sanity' }, async ({
    page,
    electronApp,
    collectionFixturePath
  }) => {
    await openCollectionFromDialog(page, electronApp, collectionFixturePath!);
    await openRequest(page, LEVELS_COLLECTION, REQUEST_PROBE);
    await waitForGuestReady(page, electronApp);

    await test.step('Preview reports that collection-only APIs are not available', async () => {
      await expect
        .poll(() => guestEval(page, electronApp, PREVIEW_TEXT))
        .toContain(REQUEST_LEVEL_API_ERRORS);
    });
  });

  test('TC-6031: Verify given app apis are available at collection level', { tag: '@sanity' }, async ({
    page,
    electronApp,
    collectionFixturePath
  }) => {
    await openCollectionFromDialog(page, electronApp, collectionFixturePath!);
    await openRequest(page, LEVELS_COLLECTION, COLLECTION_PROBE);
    await waitForGuestReady(page, electronApp);

    await test.step('Preview shows the collection and lists its request', async () => {
      await expect
        .poll(() => guestEval(page, electronApp, PREVIEW_TEXT))
        .toContain(COLLECTION_LEVEL_API_LINES);

      const preview = await guestEval(page, electronApp, PREVIEW_TEXT);
      const collectionLine = String(preview).split('\n').find((line) => line.startsWith('collection: '));
      if (!collectionLine) {
        throw new Error('collection line missing from preview');
      }
      const collection = JSON.parse(collectionLine.replace(/^collection: /, ''));
      expect(collection.name).toBe(LEVELS_COLLECTION);
      expect(typeof collection.pathname).toBe('string');
      expect(collection.pathname.length).toBeGreaterThan(0);
      expect(String(preview)).toMatch(new RegExp(`pathname: .*${REQUEST_PROBE}\\.yml`));
      await expect
        .poll(() => guestEval(page, electronApp, PREVIEW_TEXT))
        .toContain('runRequest() status: 200');
      await expect
        .poll(() => guestEval(page, electronApp, PREVIEW_TEXT))
        .toContain(`onCollectionChange name: ${LEVELS_COLLECTION}`);
      await expect
        .poll(() => guestEval(page, electronApp, PREVIEW_TEXT))
        .toMatch(/onThemeChange mode: (light|dark)/);
    });
  });

  test('TC-6028: Verify given app apis are available at request level', { tag: '@sanity' }, async ({
    page,
    electronApp,
    collectionFixturePath
  }) => {
    await openCollectionFromDialog(page, electronApp, collectionFixturePath!);
    await openRequest(page, LEVELS_COLLECTION, REQUEST_PROBE);
    await waitForGuestReady(page, electronApp);

    await test.step('Preview shows the request ctx APIs', async () => {
      await expect
        .poll(() => guestEval(page, electronApp, PREVIEW_TEXT))
        .toContain(REQUEST_API_LINES);
      await expect
        .poll(() => guestEval(page, electronApp, PREVIEW_TEXT))
        .toContain('onTestsChange count: 0');
      await expect
        .poll(() => guestEval(page, electronApp, PREVIEW_TEXT))
        .toContain('onAssertionsChange count: 0');
      await expect
        .poll(() => guestEval(page, electronApp, PREVIEW_TEXT))
        .toMatch(/onThemeChange mode: (light|dark)/);
    });

    await test.step('Send calls submitRequest and onResponseChange', async () => {
      await clickActiveAppGuestButton(page, electronApp, 'send');
      await expect
        .poll(() => guestEval(page, electronApp, PREVIEW_TEXT))
        .toContain('submitRequest() status: 200');
      await expect
        .poll(() => guestEval(page, electronApp, PREVIEW_TEXT))
        .toContain('onResponseChange status: 200');
      await expect
        .poll(() => guestEval(page, electronApp, PREVIEW_TEXT))
        .toContain('onTestsChange count: 1');
      await expect
        .poll(() => guestEval(page, electronApp, PREVIEW_TEXT))
        .toContain('onAssertionsChange count: 1');
    });
  });

  test('TC-6027: Verify given app apis are available at request and collection level both to be applied', { tag: '@sanity' }, async ({
    page,
    electronApp,
    collectionFixturePath
  }) => {
    await openCollectionFromDialog(page, electronApp, collectionFixturePath!);

    const readSharedPreview = async () => {
      await expect
        .poll(() => guestEval(page, electronApp, PREVIEW_TEXT))
        .toContain('onInit ran: yes');
      return String(await guestEval(page, electronApp, PREVIEW_TEXT));
    };

    await test.step('Collection app preview shows the shared ctx APIs', async () => {
      await openRequest(page, LEVELS_COLLECTION, COLLECTION_PROBE);
      await waitForGuestReady(page, electronApp);
      expectSharedApiPreview(await readSharedPreview());
      await expect
        .poll(() => guestEval(page, electronApp, PREVIEW_TEXT))
        .toMatch(/onThemeChange mode: (light|dark)/);
      await clickActiveAppGuestButton(page, electronApp, 'setVar');
      await expect
        .poll(() => guestEval(page, electronApp, PREVIEW_TEXT))
        .toContain('onVariablesChange appSharedCheck: ok');
    });

    await test.step('Request app preview shows the same shared ctx APIs', async () => {
      await openRequest(page, LEVELS_COLLECTION, REQUEST_PROBE);
      await waitForGuestReady(page, electronApp);
      expectSharedApiPreview(await readSharedPreview());
      await expect
        .poll(() => guestEval(page, electronApp, PREVIEW_TEXT))
        .toMatch(/onThemeChange mode: (light|dark)/);
      await clickActiveAppGuestButton(page, electronApp, 'setVar');
      await expect
        .poll(() => guestEval(page, electronApp, PREVIEW_TEXT))
        .toContain('onVariablesChange appSharedCheck: ok-request');
    });
  });
});
