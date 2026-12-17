const http = require('node:http');
const { newQuickJSWASMModule } = require('quickjs-emscripten');
const { createManagedQuickJsContext } = require('../src/sandbox/quickjs/utils');
const addAxiosShimToContext = require('../src/sandbox/quickjs/shims/lib/axios');

describe('Safe Mode axios validateStatus', () => {
  let server, url, wasm;

  beforeAll(async () => {
    wasm = await newQuickJSWASMModule();
    server = http.createServer((req, res) => {
      if (req.url === '/next') {
        res.end('ok');
        return;
      }
      if (req.url === '/missing') {
        res.writeHead(404);
        res.end('missing');
        return;
      }
      res.writeHead(302, { Location: '/next' });
      res.end('redirect');
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    url = 'http://127.0.0.1:' + server.address().port;
  });

  afterAll(() => new Promise((resolve) => server.close(resolve)));

  const run = async (script) => {
    const context = createManagedQuickJsContext(wasm);
    const { vm } = context;
    try {
      await addAxiosShimToContext(vm);
      const promise = vm.unwrapResult(vm.evalCodeRetained(`(async () => {
        const url = '${url}';
        const config = { maxRedirects: 0, proxy: false };
        try {
          ${script}
        } catch (error) {
          return { message: error.message, status: error.response?.status, code: error.code };
        }
      })()`));
      const result = await vm.resolvePromise(promise);
      promise.dispose();
      return vm.unwrapResult(result).consume(vm.dump);
    } finally {
      await context.waitForPendingDeferreds();
      context.dispose();
    }
  };

  it.each([
    'axios({ url, ...config })',
    'axios(url, config)',
    'axios.get(url, config)',
    'axios.delete(url, config)',
    'axios.post(url, "body", config)',
    'axios.put(url, "body", config)',
    'axios.patch(url, "body", config)'
  ])('accepts a redirect with a script callback in %s', async (call) => {
    const result = await run(`
      const expected = 302;
      config.validateStatus = (status) => status === expected;
      const response = await ${call};
      return [response.status, response.data, response.headers.location];
    `);
    expect(result).toEqual([302, 'redirect', '/next']);
  });

  it('uses the default status check without a callback', async () => {
    expect(await run('return await axios.get(url, config);')).toMatchObject({ status: 302, code: 'ERR_BAD_RESPONSE' });
  });

  it('rejects a 200 response when the callback returns false', async () => {
    expect(await run(`
      config.validateStatus = (status) => status === 302;
      return await axios.get(url + '/next', config);
    `)).toEqual({ status: 200, message: 'Request failed with status code 200', code: 'ERR_BAD_RESPONSE' });
  });

  it('keeps Axios error details for a rejected 404', async () => {
    const result = await run(`
      config.validateStatus = (status) => status === 302;
      try {
        await axios.get(url + '/missing', config);
      } catch (error) {
        return [error.isAxiosError, error.code, error.response.data, error.config.method];
      }
    `);
    expect(result).toEqual([true, 'ERR_BAD_REQUEST', 'missing', 'get']);
  });

  it('propagates a callback error inside the sandbox', async () => {
    expect(await run(`
      config.validateStatus = () => { throw new Error('invalid status'); };
      return await axios.get(url, config);
    `)).toEqual({ message: 'invalid status' });
  });
});
