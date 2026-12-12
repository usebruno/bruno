const mockCloseSession = jest.fn();
jest.mock('../session-pool', () => ({ closeSessionByToken: (...a: unknown[]) => mockCloseSession(...a) }));

import { Readable } from 'node:stream';
import { isHttp11RequiredError, rememberHttp1Required, isHttp1Required, clearHttp1Required } from '../http1-required';
import { addHttp2RetryInterceptor } from '../http2-retry';

// axios-like instance: callable, with a response error-interceptor registry.
const makeInstance = (handler: (cfg: any) => Promise<any>) => {
  let rejected: ((e: any) => any) | undefined;
  const instance: any = (config: any) =>
    handler(config).catch((e: any) => (rejected ? rejected(e) : Promise.reject(e)));
  instance.interceptors = { response: { use: (_f: any, r: any) => { rejected = r; } } };
  return instance;
};

const rstError = (cfg: any) => Object.assign(new Error('Stream closed with error code NGHTTP2_HTTP_1_1_REQUIRED'), { code: 'ERR_HTTP2_STREAM_ERROR', config: cfg, request: { rstCode: 13 } });
const goawayError = (cfg: any) => Object.assign(new Error('Session closed with error code 13'), { code: 'ERR_HTTP2_SESSION_ERROR', config: cfg });
const AUTO = { mode: 'auto', serverToken: 'key-iis' };

beforeEach(() => {
  mockCloseSession.mockReset();
  clearHttp1Required();
});

describe('isHttp11RequiredError', () => {
  it('recognises code 13 from a stream reset and from a GOAWAY', () => {
    expect(isHttp11RequiredError({ rstCode: 13 })).toBe(true);
    expect(isHttp11RequiredError({ request: { rstCode: 13 } })).toBe(true);
    expect(isHttp11RequiredError({ message: 'Stream closed with error code NGHTTP2_HTTP_1_1_REQUIRED' })).toBe(true);
    expect(isHttp11RequiredError({ message: 'Session closed with error code 13' })).toBe(true);
  });

  it('ignores other codes', () => {
    expect(isHttp11RequiredError({ message: 'Session closed with error code 130' })).toBe(false);
    expect(isHttp11RequiredError({ rstCode: 7 })).toBe(false);
    expect(isHttp11RequiredError(null)).toBe(false);
  });
});

describe('server memory', () => {
  it('remembers a server until the memory expires', () => {
    expect(isHttp1Required('key-iis')).toBe(false);
    rememberHttp1Required('key-iis');
    expect(isHttp1Required('key-iis')).toBe(true);
    expect(isHttp1Required('key-other')).toBe(false);
    rememberHttp1Required('key-iis', -1);
    expect(isHttp1Required('key-iis')).toBe(false);
  });
});

describe('fallback through the retry interceptor', () => {
  it.each([['RST_STREAM', rstError], ['GOAWAY', goawayError]])('Auto, %s: remembers the server, closes its session and retries once over HTTP/1.1', async (_, makeError) => {
    const attempts: boolean[] = [];
    const instance = makeInstance(async (cfg) => {
      attempts.push(!!cfg.__brunoHttp1Required);
      if (!cfg.__brunoHttp1Required) return Promise.reject(makeError(cfg));
      return { status: 200 };
    });
    addHttp2RetryInterceptor(instance);

    const timeline: any[] = [];
    const res = await instance({ url: 'https://iis', data: '{"a":1}', __brunoHttp2: AUTO, metadata: { timeline } });
    expect(res.status).toBe(200);
    expect(attempts).toEqual([false, true]);
    expect(isHttp1Required('key-iis')).toBe(true);
    expect(mockCloseSession).toHaveBeenCalledWith('key-iis');
    expect(timeline.map((t) => t.message)).toContain('The server refused HTTP/2 with HTTP_1_1_REQUIRED; retrying over HTTP/1.1');
  });

  it('Auto: does not resend a stream body, but still remembers the server', async () => {
    let calls = 0;
    const instance = makeInstance(async (cfg) => {
      calls++;
      return Promise.reject(rstError(cfg));
    });
    addHttp2RetryInterceptor(instance);

    await expect(instance({ url: 'https://iis', data: Readable.from(['x']), __brunoHttp2: AUTO }))
      .rejects.toMatchObject({ code: 'ERR_HTTP2_HTTP_1_1_REQUIRED', message: expect.stringContaining('send the request again') });
    expect(calls).toBe(1);
    expect(isHttp1Required('key-iis')).toBe(true);
  });

  it('Auto: retries only once', async () => {
    let calls = 0;
    const instance = makeInstance(async (cfg) => {
      calls++;
      return Promise.reject(rstError(cfg));
    });
    addHttp2RetryInterceptor(instance);

    await expect(instance({ url: 'https://iis', __brunoHttp2: AUTO })).rejects.toMatchObject({ code: 'ERR_HTTP2_HTTP_1_1_REQUIRED' });
    expect(calls).toBe(2);
  });

  it('HTTP/2 forced: no retry, a clear error, nothing remembered', async () => {
    let calls = 0;
    const instance = makeInstance(async (cfg) => {
      calls++;
      return Promise.reject(goawayError(cfg));
    });
    addHttp2RetryInterceptor(instance);

    await expect(instance({ url: 'https://iis', __brunoHttp2: { mode: 'http2', serverToken: 'key-iis' } }))
      .rejects.toMatchObject({ code: 'ERR_HTTP2_HTTP_1_1_REQUIRED', message: 'The server requires HTTP/1.1 for this request (HTTP_1_1_REQUIRED). Use Auto or HTTP/1.1.' });
    expect(calls).toBe(1);
    expect(isHttp1Required('key-iis')).toBe(false);
  });

  it('leaves a request that did not use the HTTP/2 transport alone', async () => {
    const instance = makeInstance(async (cfg) => Promise.reject(rstError(cfg)));
    addHttp2RetryInterceptor(instance);
    await expect(instance({ url: 'https://iis' })).rejects.toMatchObject({ code: 'ERR_HTTP2_STREAM_ERROR' });
    expect(isHttp1Required('key-iis')).toBe(false);
  });
});

describe('retry: drops the HTTP/2 transport, resets the timeout, retries once per server', () => {
  it('drops the HTTP/2 transport before resending, so bru.sendRequest retries over HTTP/1.1', async () => {
    const seen: any[] = [];
    const instance = makeInstance(async (cfg) => {
      seen.push(cfg.transport);
      if (seen.length === 1) return Promise.reject(rstError(cfg));
      return { status: 200 };
    });
    addHttp2RetryInterceptor(instance);

    const h2Transport = { request: () => {}, __bruno_http2: true };
    await instance({ url: 'https://iis', transport: h2Transport, __brunoHttp2: AUTO });
    expect(seen).toEqual([h2Transport, undefined]);
  });

  it('keeps a transport that is not ours', async () => {
    const seen: any[] = [];
    const instance = makeInstance(async (cfg) => {
      seen.push(cfg.transport);
      if (seen.length === 1) return Promise.reject(rstError(cfg));
      return { status: 200 };
    });
    addHttp2RetryInterceptor(instance);

    const other = { request: () => {} };
    await instance({ url: 'https://iis', transport: other, __brunoHttp2: AUTO });
    expect(seen).toEqual([other, other]);
  });

  it('retries once per server: a redirect to another server that also refuses gets its own retry', async () => {
    let calls = 0;
    const instance = makeInstance(async (cfg) => {
      calls++;
      // first attempt on server B after a retry already happened for server A
      if (calls === 1) return Promise.reject(rstError(cfg));
      return { status: 200 };
    });
    addHttp2RetryInterceptor(instance);

    const res = await instance({ url: 'https://b', __brunoHttp2: { mode: 'auto', serverToken: 'key-b' }, __brunoHttp1RetriedFor: 'key-a' });
    expect(res.status).toBe(200);
    expect(calls).toBe(2);
  });

  it('the HTTP/1.1 retry gets the full request timeout back (bru.sendRequest does not rerun setup)', async () => {
    const timeouts: number[] = [];
    const instance = makeInstance(async (cfg) => {
      timeouts.push(cfg.timeout);
      if (timeouts.length === 1) return Promise.reject(rstError(cfg));
      return { status: 200 };
    });
    addHttp2RetryInterceptor(instance);

    // the version check used 1500 of 2000 ms, leaving 500 for the first attempt
    await instance({ url: 'https://iis', timeout: 500, __brunoRequestTimeout: 2000, __brunoHttp2: AUTO });
    expect(timeouts).toEqual([500, 2000]);
  });
});
