const { configureRequest, promisifyStream, hasStreamHeaders, bufferResponseBody } = require('../../src/ipc/network/index');
const { Readable } = require('stream');

describe('index: hasStreamHeaders', () => {
  it('returns true when content-type is text/event-stream', () => {
    const h = { get: (k) => (k === 'content-type' ? 'text/event-stream' : null) };
    expect(hasStreamHeaders(h)).toBe(true);
  });

  it('returns true when content-type includes charset alongside text/event-stream', () => {
    const h = { get: (k) => (k === 'content-type' ? 'text/event-stream; charset=utf-8' : null) };
    expect(hasStreamHeaders(h)).toBe(true);
  });

  it('returns false for application/json', () => {
    const h = { get: (k) => (k === 'content-type' ? 'application/json' : null) };
    expect(hasStreamHeaders(h)).toBe(false);
  });

  it('returns false when content-type header is missing', () => {
    const h = { get: () => null };
    expect(hasStreamHeaders(h)).toBe(false);
  });
});

describe('index: bufferResponseBody', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  const start = (headers = {}) => {
    const data = new Readable({ read() {} });
    const preview = jest.fn();
    const controller = new AbortController();
    const body = bufferResponseBody({
      data,
      headers: {
        'content-type': 'Text/HTML; charset=utf-8',
        'transfer-encoding': 'Chunked',
        ...headers
      }
    }, preview, controller.signal);
    return { data, preview, body, controller };
  };

  it('previews complete characters before close and preserves every byte', async () => {
    const { data, preview, body } = start();
    const bytes = Buffer.from('<p>🌍</p>');
    data.emit('data', bytes.subarray(0, 5));
    jest.advanceTimersByTime(150);
    expect(preview).toHaveBeenLastCalledWith('<p>');
    data.emit('data', bytes.subarray(5));
    jest.advanceTimersByTime(150);
    expect(preview).toHaveBeenLastCalledWith(bytes.toString());
    data.emit('close');
    expect(Buffer.from(await body)).toEqual(bytes);
  });

  it.each([
    { 'content-type': 'application/json' },
    { 'content-type': 'application/octet-stream' },
    { 'content-type': 'text/event-stream' },
    { 'transfer-encoding': undefined },
    { 'content-disposition': 'attachment; filename=page.html' }
  ])('skips the preview for %o', async (headers) => {
    const { data, preview, body } = start(headers);
    data.emit('data', Buffer.from('body'));
    jest.advanceTimersByTime(150);
    data.emit('close');
    await body;
    expect(preview).not.toHaveBeenCalled();
  });

  it('limits previews to recent text without splitting a character or truncating the response', async () => {
    const { data, preview, body } = start();
    const tail = 'x'.repeat(64 * 1024 - 1);
    const bytes = Buffer.from('first🌍' + tail);
    data.emit('data', bytes);
    jest.advanceTimersByTime(150);
    expect(preview).toHaveBeenLastCalledWith(tail);
    data.emit('close');
    expect(Buffer.from(await body).equals(bytes)).toBe(true);
  });

  it('stops reading and drops pending updates on cancellation', async () => {
    const { data, preview, body, controller } = start();
    data.emit('data', Buffer.from('partial'));
    controller.abort();
    expect(data.destroyed).toBe(true);
    await expect(body).rejects.toMatchObject({ code: 'ERR_CANCELED' });
    jest.runOnlyPendingTimers();
    expect(preview).not.toHaveBeenCalled();
  });
});

describe('index: promisifyStream', () => {
  it('resolves with concatenated chunks on close', async () => {
    const stream = new Readable({ read() {} });
    const resultPromise = promisifyStream(stream, null, false);
    stream.emit('data', Buffer.from('hello '));
    stream.emit('data', Buffer.from('world'));
    stream.emit('close');
    const result = await resultPromise;
    expect(Buffer.from(result).toString()).toBe('hello world');
  });

  it('resolves immediately on first data chunk when closeOnFirst is true', async () => {
    const stream = new Readable({ read() {} });
    const resultPromise = promisifyStream(stream, null, true);
    stream.push(Buffer.from('first'));
    const result = await resultPromise;
    expect(Buffer.from(result).toString()).toBe('first');
  });

  it('calls abortController.abort() when closeOnFirst is true', async () => {
    const stream = new Readable({ read() {} });
    const abortController = { abort: jest.fn() };
    const resultPromise = promisifyStream(stream, abortController, true);
    stream.push(Buffer.from('data'));
    await resultPromise;
    expect(abortController.abort).toHaveBeenCalled();
  });

  it('rejects when stream emits error', async () => {
    const stream = new Readable({ read() {} });
    const resultPromise = promisifyStream(stream, null, false);
    stream.emit('error', new Error('stream error'));
    await expect(resultPromise).rejects.toThrow('stream error');
  });
});

// Integration tests: full configureRequest (URL must survive cookie-jar parse)
describe('index: configureRequest — URL normalization', () => {
  it('prepends http:// to localhost:port', async () => {
    const request = { method: 'GET', url: 'localhost:8080', body: {} };
    await configureRequest(null, {}, request, null, null, null, null);
    expect(request.url).toEqual('http://localhost:8080');
  });

  it('prepends http:// to localhost', async () => {
    const request = { method: 'GET', url: 'localhost', body: {} };
    await configureRequest(null, {}, request, null, null, null, null);
    expect(request.url).toEqual('http://localhost');
  });

  it('prepends http:// to 127.0.0.1:port', async () => {
    const request = { method: 'GET', url: '127.0.0.1:3000', body: {} };
    await configureRequest(null, {}, request, null, null, null, null);
    expect(request.url).toEqual('http://127.0.0.1:3000');
  });

  it('prepends http:// to example.com/api/v1', async () => {
    const request = { method: 'GET', url: 'example.com/api/v1', body: {} };
    await configureRequest(null, {}, request, null, null, null, null);
    expect(request.url).toEqual('http://example.com/api/v1');
  });

  it('does not prepend http:// to http://example.com', async () => {
    const request = { method: 'GET', url: 'http://example.com', body: {} };
    await configureRequest(null, {}, request, null, null, null, null);
    expect(request.url).toEqual('http://example.com');
  });

  it('does not prepend http:// to https://example.com', async () => {
    const request = { method: 'GET', url: 'https://example.com', body: {} };
    await configureRequest(null, {}, request, null, null, null, null);
    expect(request.url).toEqual('https://example.com');
  });

  it('does not prepend http:// to ftp://test-domain', async () => {
    const request = { method: 'GET', url: 'ftp://test-domain', body: {} };
    await configureRequest(null, {}, request, null, null, null, null);
    expect(request.url).toEqual('ftp://test-domain');
  });

  it('does not prepend http:// to ws://example.com/socket', async () => {
    const request = { method: 'GET', url: 'ws://example.com/socket', body: {} };
    await configureRequest(null, {}, request, null, null, null, null);
    expect(request.url).toEqual('ws://example.com/socket');
  });

  describe('with variables in the url and no interpolation values', () => {
    it('does not prepend http:// to {{baseUrl}}/api/v1 (template variable)', async () => {
      const url = '{{baseUrl}}/api/v1';
      const request = { method: 'GET', url, body: {} };
      expect.assertions(2);
      try {
        await configureRequest(null, {}, request, null, null, null, null);
      } catch (err) {
        expect(err.message).toBe('Invalid URL');
      } finally {
        expect(request.url).toEqual(url);
      }
    });

    it('does not prepend http:// to {{baseUrl}} alone (template variable)', async () => {
      const url = '{{baseUrl}}';
      const request = { method: 'GET', url, body: {} };
      expect.assertions(2);
      try {
        await configureRequest(null, {}, request, null, null, null, null);
      } catch (err) {
        expect(err.message).toBe('Invalid URL');
      } finally {
        expect(request.url).toEqual(url);
      }
    });
  });
});
