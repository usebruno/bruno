const mockAcquire = jest.fn();
jest.mock('../session-pool', () => ({ acquireSession: (...a: unknown[]) => mockAcquire(...a) }));

import { EventEmitter } from 'node:events';
import { createHttp2Transport, isHttp2UnsupportedError } from '../create-http2-transport';

const makeStream = () => Object.assign(new EventEmitter(), { rstCode: 0 });
let stream: any;

beforeEach(() => {
  stream = makeStream();
  mockAcquire.mockReset().mockReturnValue({ pooled: { request: jest.fn(() => stream) }, reused: false });
});

const OPTS = { protocol: 'https:', hostname: 'api.test', port: 8443, method: 'POST', path: '/v1?q=1', headers: { 'x-test': '1' } };

describe('sending a request and reading its response over an HTTP/2 stream', () => {
  it('acquires a session for the origin and opens a stream with endStream:false', () => {
    const t = createHttp2Transport({ tlsOptions: { ca: 'CA' }, proxyUri: 'http://p:3128' });
    const returned = t.request(OPTS, () => {});
    expect(mockAcquire).toHaveBeenCalledWith(
      expect.objectContaining({ origin: 'https://api.test:8443', tlsOptions: { ca: 'CA' }, proxyUri: 'http://p:3128' })
    );
    const pooled = mockAcquire.mock.results[0].value.pooled;
    expect(pooled.request).toHaveBeenCalledWith(expect.any(Object), { endStream: false });
    expect(returned).toBe(stream);
  });

  it('translates headers to h2 pseudo-headers', () => {
    const t = createHttp2Transport({});
    t.request(OPTS, () => {});
    const h2 = mockAcquire.mock.results[0].value.pooled.request.mock.calls[0][0];
    expect(h2[':method']).toBe('POST');
    expect(h2[':scheme']).toBe('https');
    expect(h2[':authority']).toBe('api.test:8443');
    expect(h2[':path']).toBe('/v1?q=1');
    expect(h2['x-test']).toBe('1');
  });

  it('shapes the stream like an IncomingMessage on the response event', () => {
    const t = createHttp2Transport({});
    let res: any;
    t.request(OPTS, (r) => { res = r; });
    stream.emit('response', { ':status': 204, 'content-type': 'text/plain' });
    expect(res).toBe(stream);
    expect(res.statusCode).toBe(204);
    expect(res.statusMessage).toBe('No Content');
    expect(res.httpVersion).toBe('2.0');
    expect(res.httpVersionMajor).toBe(2);
    expect(res.httpVersionMinor).toBe(0);
    // axios exposes this stream as response.request; readers use request.res.httpVersion
    expect(res.res).toBe(stream);
    expect(res.headers).toEqual({ 'content-type': 'text/plain' }); // :status stripped
    expect(res.protocol).toBe('https:');
    expect(res.host).toBe('api.test');
    expect(res.path).toBe('/v1?q=1');
  });

  it('emits an error if the stream closes before a response (RST before headers)', () => {
    const t = createHttp2Transport({});
    t.request(OPTS, () => {});
    stream.rstCode = 8; // CANCEL
    const onError = jest.fn();
    stream.on('error', onError);
    stream.emit('close');
    expect(onError).toHaveBeenCalledTimes(1);
    const err = onError.mock.calls[0][0];
    expect(err.code).toBe('ERR_HTTP2_STREAM_CLOSED_EARLY');
    expect(err.message).toContain('CANCEL');
    expect(err.rstCode).toBe(8);
  });

  it('does not error on close after a response that ended cleanly (END_STREAM received)', () => {
    const t = createHttp2Transport({});
    t.request(OPTS, () => {});
    stream.emit('response', { ':status': 200 });
    const onError = jest.fn();
    stream.on('error', onError);
    stream.emit('end'); // clean end of body
    stream.emit('close');
    expect(onError).not.toHaveBeenCalled();
  });

  it('errors a truncated response (close after headers, before END_STREAM)', () => {
    // The server destroyed the session mid-body: headers arrived but the body never ended.
    const t = createHttp2Transport({});
    t.request(OPTS, () => {});
    stream.emit('response', { ':status': 200 });
    const onError = jest.fn();
    stream.on('error', onError);
    stream.emit('close'); // no 'end' first
    expect(onError).toHaveBeenCalledTimes(1);
    const err = onError.mock.calls[0][0];
    expect(err.code).toBe('ERR_HTTP2_RESPONSE_TRUNCATED');
    expect(err.message).toContain('truncated');
  });

  it('errors when the session is destroyed mid-body (Node ends the closed stream)', () => {
    // Node ends the readable when it destroys the stream, so 'end' fires without END_STREAM.
    const t = createHttp2Transport({});
    t.request(OPTS, () => {});
    stream.emit('response', { ':status': 200 });
    const onError = jest.fn();
    stream.on('error', onError);
    Object.assign(stream, { closed: true, rstCode: 8 }); // CANCEL
    stream.emit('end');
    stream.emit('close');
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError.mock.calls[0][0].code).toBe('ERR_HTTP2_RESPONSE_TRUNCATED');
  });

  it('treats a full response followed by RST_STREAM NO_ERROR as complete', () => {
    const t = createHttp2Transport({});
    t.request(OPTS, () => {});
    stream.emit('response', { ':status': 200 });
    const onError = jest.fn();
    stream.on('error', onError);
    Object.assign(stream, { closed: true, rstCode: 0 });
    stream.emit('end');
    stream.emit('close');
    expect(onError).not.toHaveBeenCalled();
  });

  it('does not double-emit when a real error fires before close', () => {
    const t = createHttp2Transport({});
    t.request(OPTS, () => {});
    stream.emit('error', new Error('boom')); // transport's once-listener marks settled
    const onError = jest.fn();
    stream.on('error', onError);
    stream.emit('close');
    expect(onError).not.toHaveBeenCalled();
  });

  it('does not emit a truncation error after a stream error mid-body', () => {
    // RST mid-body: headers arrived, then 'error', then 'close' without 'end'.
    const t = createHttp2Transport({});
    t.request(OPTS, () => {});
    stream.emit('response', { ':status': 200 });
    stream.emit('error', new Error('RST mid-body')); // consumed by the transport's once-listener
    const onError = jest.fn();
    stream.on('error', onError);
    stream.emit('close');
    expect(onError).not.toHaveBeenCalled();
  });

  it('destroys a handed-off socket when the pool reuses an existing session', () => {
    const sock = { destroy: jest.fn() };
    mockAcquire.mockReturnValue({ pooled: { request: jest.fn(() => stream) }, reused: true });
    createHttp2Transport({ socket: sock as any }).request(OPTS, () => {});
    expect(sock.destroy).toHaveBeenCalled();
  });

  it('keeps the handed-off socket on a fresh session (miss)', () => {
    const sock = { destroy: jest.fn() };
    mockAcquire.mockReturnValue({ pooled: { request: jest.fn(() => stream) }, reused: false });
    createHttp2Transport({ socket: sock as any }).request(OPTS, () => {});
    expect(sock.destroy).not.toHaveBeenCalled();
  });

  it('defaults method to GET and path to /', () => {
    const t = createHttp2Transport({});
    t.request({ protocol: 'https:', hostname: 'h' } as any, () => {});
    const h2 = mockAcquire.mock.results[0].value.pooled.request.mock.calls[0][0];
    expect(h2[':method']).toBe('GET');
    expect(h2[':path']).toBe('/');
  });
});

describe('errors from a session that failed to connect (BRU-5219)', () => {
  // Node cancels a queued stream with ERR_HTTP2_STREAM_CANCEL and keeps the real error in `cause`.
  const cancelled = (cause: { code?: string; message: string }) =>
    Object.assign(new Error(`The pending stream has been canceled (caused by: ${cause.message})`), {
      code: 'ERR_HTTP2_STREAM_CANCEL',
      cause: Object.assign(new Error(cause.message), { code: cause.code })
    });

  // What Axios sees: it adds its error listener after the transport returns the stream.
  const errorSeenByAxios = (err: Error) => {
    const t = createHttp2Transport({});
    const s = t.request(OPTS, () => {});
    let seen: any;
    s.on('error', (e: any) => { seen = e; });
    s.emit('error', err);
    return seen;
  };

  it('reports connection refused as itself', () => {
    const seen = errorSeenByAxios(cancelled({ code: 'ECONNREFUSED', message: 'connect ECONNREFUSED 127.0.0.1:8999' }));
    expect(seen.code).toBe('ECONNREFUSED');
    expect(seen.message).toBe('connect ECONNREFUSED 127.0.0.1:8999');
    expect(seen.cause.code).toBe('ECONNREFUSED');
  });

  it('reports a certificate error as itself', () => {
    const seen = errorSeenByAxios(cancelled({ code: 'DEPTH_ZERO_SELF_SIGNED_CERT', message: 'self-signed certificate' }));
    expect(seen.code).toBe('DEPTH_ZERO_SELF_SIGNED_CERT');
    expect(seen.message).toBe('self-signed certificate');
  });

  it('explains a server without HTTP/2 (Node / OpenSSL wording)', () => {
    const seen = errorSeenByAxios(cancelled({
      code: 'ERR_SSL_TLSV1_ALERT_NO_APPLICATION_PROTOCOL',
      message: 'error:0A000460:SSL routines:ssl3_read_bytes:tlsv1 alert no application protocol'
    }));
    expect(seen.code).toBe('ERR_HTTP2_NOT_SUPPORTED');
    expect(seen.message).toBe('The server does not support HTTP/2. Use Auto or HTTP/1.1.');
    expect(seen.message).not.toMatch(/pending stream/i);
  });

  it('explains a server without HTTP/2 (Electron / BoringSSL wording, no code)', () => {
    const seen = errorSeenByAxios(cancelled({
      message: 'error:10000460:SSL routines:OPENSSL_internal:TLSV1_ALERT_NO_APPLICATION_PROTOCOL:SSL alert number 120'
    }));
    expect(seen.code).toBe('ERR_HTTP2_NOT_SUPPORTED');
  });

  it('explains a protocol error before any response', () => {
    const message = 'HTTP/2 protocol error before any response. The server probably does not support HTTP/2. Use Auto or HTTP/1.1.';
    // Node cancels a stream it never sent (pending) or errors one already sent, both before headers.
    const pendingStream = errorSeenByAxios(cancelled({ code: 'ERR_HTTP2_ERROR', message: 'Protocol error' }));
    expect(pendingStream).toMatchObject({ code: 'ERR_HTTP2_PROTOCOL_ERROR', message });
    const sentStream = errorSeenByAxios(Object.assign(new Error('Protocol error'), { code: 'ERR_HTTP2_ERROR' }));
    expect(sentStream).toMatchObject({ code: 'ERR_HTTP2_PROTOCOL_ERROR', message });
  });

  it('leaves a protocol error after the response headers unchanged', () => {
    const t = createHttp2Transport({});
    const s = t.request(OPTS, () => {});
    s.emit('response', { ':status': 200 });
    let seen: any;
    s.on('error', (e: any) => { seen = e; });
    s.emit('error', Object.assign(new Error('Protocol error'), { code: 'ERR_HTTP2_ERROR' }));
    expect(seen).toMatchObject({ code: 'ERR_HTTP2_ERROR', message: 'Protocol error' });
  });

  it('keeps the cancel error for a request the user aborted', () => {
    const aborted = Object.assign(new Error('The pending stream has been canceled (caused by: The operation was aborted)'), {
      code: 'ERR_HTTP2_STREAM_CANCEL',
      cause: Object.assign(new Error('The operation was aborted'), { name: 'AbortError', code: 'ABORT_ERR' })
    });
    expect(errorSeenByAxios(aborted).code).toBe('ERR_HTTP2_STREAM_CANCEL');
  });

  it('leaves a cancel without a cause, and other errors, unchanged', () => {
    const bare = Object.assign(new Error('The pending stream has been canceled'), { code: 'ERR_HTTP2_STREAM_CANCEL' });
    expect(errorSeenByAxios(bare).message).toBe('The pending stream has been canceled');

    const other = Object.assign(new Error('Stream closed with error code NGHTTP2_INTERNAL_ERROR'), { code: 'ERR_HTTP2_STREAM_ERROR' });
    const seen = errorSeenByAxios(other);
    expect(seen.code).toBe('ERR_HTTP2_STREAM_ERROR');
    expect(seen.message).toBe('Stream closed with error code NGHTTP2_INTERNAL_ERROR');
  });
});

describe('errors fixed by changing the HTTP version', () => {
  it('matches the errors that changing the HTTP version fixes', () => {
    for (const code of ['ERR_HTTP2_NOT_SUPPORTED', 'ERR_HTTP2_PROTOCOL_ERROR', 'ERR_H2_NOT_NEGOTIATED', 'ERR_HTTP2_HTTP_1_1_REQUIRED']) {
      expect(isHttp2UnsupportedError({ code })).toBe(true);
    }
  });

  it('ignores other errors', () => {
    for (const error of [{ code: 'ECONNREFUSED' }, { code: 'ERR_HTTP2_ERROR' }, {}, null, undefined]) {
      expect(isHttp2UnsupportedError(error)).toBe(false);
    }
  });
});
