jest.mock('../create-http2-transport', () => ({
  createHttp2Transport: jest.fn(() => ({ request: jest.fn() }))
}));
jest.mock('../negotiate-http-version', () => ({
  negotiateHttpVersion: jest.fn(),
  canUseHttp2: jest.fn((mode: string) => mode === 'http2' || mode === 'auto')
}));
jest.mock('../http1-required', () => ({
  isHttp1Required: jest.fn(() => false)
}));
jest.mock('../session-pool', () => ({
  hasLiveSession: jest.fn(() => false),
  getSessionKey: jest.fn((p: any) => `key|${p.origin}|${p.proxyUri}`),
  sessionToken: (key: string) => jest.requireActual('../session-pool').sessionToken(key)
}));
jest.mock('../proxy-tunnel', () => ({
  proxyKeyFor: jest.fn(() => null),
  redactProxyUri: jest.fn((u: string) => u),
  connectThroughProxy: jest.fn()
}));

import { applyHttp2Transport, applyBasicAuthHeader } from '../apply-http2-transport';
import { createHttp2Transport } from '../create-http2-transport';
import { negotiateHttpVersion } from '../negotiate-http-version';
import { isHttp1Required } from '../http1-required';
import { hasLiveSession } from '../session-pool';
import { proxyKeyFor, connectThroughProxy } from '../proxy-tunnel';

const mockCreate = createHttp2Transport as jest.Mock;
const mockNegotiate = negotiateHttpVersion as jest.Mock;
const mockHasLive = hasLiveSession as jest.Mock;
const mockProxyKey = proxyKeyFor as jest.Mock;
const mockTunnel = connectThroughProxy as jest.Mock;
const mockHttp1Required = isHttp1Required as jest.Mock;

const makeConfig = (over: Record<string, any> = {}): any => ({
  url: 'https://example.com/path',
  headers: {},
  httpsAgent: { options: { rejectUnauthorized: true } },
  transport: { request: () => {}, __bruno_http2: true }, // marked h2 left over from a previous redirect
  ...over
});

beforeEach(() => {
  jest.clearAllMocks();
  mockHasLive.mockReturnValue(false);
  mockProxyKey.mockReturnValue(null);
  mockHttp1Required.mockReturnValue(false);
});

describe('applyHttp2Transport (shared)', () => {
  it('does nothing for http1 mode and preserves a foreign (non-h2) transport', async () => {
    // A non-h2 transport (e.g. the Connection-omitting wrapper) must survive the http1 path.
    const foreign = { request: () => {} };
    const config = makeConfig({ transport: foreign });
    await applyHttp2Transport({ config, mode: 'http1' });
    expect(config.transport).toBe(foreign);
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('clears a stale h2 transport we attached (redirect cleanup), on the http1 path', async () => {
    const staleH2: any = { request: () => {}, __bruno_http2: true };
    const config = makeConfig({ transport: staleH2 });
    await applyHttp2Transport({ config, mode: 'http1' });
    expect(config.transport).toBeUndefined();
  });

  describe('direct connection (no proxy)', () => {
    it('attaches the transport when the server selects h2', async () => {
      mockNegotiate.mockResolvedValue({ httpVersion: 2 });
      const config = makeConfig();

      await applyHttp2Transport({ config, mode: 'auto' });

      expect(mockNegotiate).toHaveBeenCalledWith(
        expect.objectContaining({ url: config.url, mode: 'auto', proxyUri: null })
      );
      expect(mockCreate).toHaveBeenCalledWith(
        expect.objectContaining({ proxyUri: null, socket: null })
      );
      expect(config.transport).toEqual(expect.objectContaining({ request: expect.any(Function), __bruno_http2: true }));
    });

    it('leaves HTTP/1.1 in place when the server declines h2', async () => {
      mockNegotiate.mockResolvedValue({ httpVersion: 1 });
      const config = makeConfig();

      await applyHttp2Transport({ config, mode: 'auto' });

      expect(mockCreate).not.toHaveBeenCalled();
      expect(config.transport).toBeUndefined();
    });
  });

  describe('timeline (desktop app)', () => {
    it('logs the ALPN line, the version line, and the basic-auth note when h2 is selected', async () => {
      mockNegotiate.mockResolvedValue({ httpVersion: 2, reason: 'ALPN negotiated h2', offered: ['h2', 'http/1.1'], alpn: 'h2' });
      const timeline: any[] = [];
      const config = makeConfig({ auth: { username: 'u', password: 'p' } });

      await applyHttp2Transport({ config, mode: 'auto', timeline });

      const messages = timeline.map((t) => t.message);
      expect(messages).toEqual(
        expect.arrayContaining([
          expect.stringContaining('ALPN: offered h2, http/1.1 · server accepted h2'),
          expect.stringContaining('HTTP/2 selected (ALPN negotiated h2)'),
          expect.stringContaining('Authorization header built')
        ])
      );
    });

    it('logs the HTTP/1.1 decision and no basic-auth note when h2 is declined', async () => {
      mockNegotiate.mockResolvedValue({ httpVersion: 1, reason: 'server lacks h2' });
      const timeline: any[] = [];
      const config = makeConfig();

      await applyHttp2Transport({ config, mode: 'auto', timeline });

      const messages = timeline.map((t) => t.message);
      expect(messages).toEqual(expect.arrayContaining([expect.stringContaining('HTTP/1.1 selected (server lacks h2)')]));
      expect(messages.some((m) => m.includes('Authorization header built'))).toBe(false);
    });

    it('uses agentOptions as the TLS override when provided', async () => {
      mockNegotiate.mockResolvedValue({ httpVersion: 2 });
      const agentOptions = { rejectUnauthorized: false, ca: 'CUSTOM' };
      const config = makeConfig();

      await applyHttp2Transport({ config, mode: 'http2', agentOptions, timeline: [] });

      expect(mockNegotiate).toHaveBeenCalledWith(expect.objectContaining({ tlsOptions: agentOptions }));
      expect(mockCreate).toHaveBeenCalledWith(expect.objectContaining({ tlsOptions: agentOptions }));
    });
  });

  describe('cleartext (http://) through a proxy', () => {
    const cleartextProxied = () =>
      makeConfig({ url: 'http://example.com/x', httpAgent: { proxy: { href: 'http://proxy:8080' } } });

    it('auto: falls back to HTTP/1.1 over the proxy (no direct dial / no leak)', async () => {
      mockProxyKey.mockReturnValue('http://proxy:8080');
      const config = cleartextProxied();

      await applyHttp2Transport({ config, mode: 'auto' });

      expect(mockNegotiate).not.toHaveBeenCalled();
      expect(mockCreate).not.toHaveBeenCalled();
      expect(config.transport).toBeUndefined();
    });

    it('forced http2: fails instead of silently downgrading', async () => {
      mockProxyKey.mockReturnValue('http://proxy:8080');
      const config = cleartextProxied();

      await expect(applyHttp2Transport({ config, mode: 'http2' })).rejects.toMatchObject({
        code: 'ERR_H2_CLEARTEXT_PROXY_UNSUPPORTED'
      });
      expect(mockCreate).not.toHaveBeenCalled();
      expect(config.transport).toBeUndefined();
    });
  });

  describe('proxied https connection', () => {
    const proxied = () =>
      makeConfig({ httpsAgent: { options: {}, proxy: { href: 'http://proxy:8080' }, connect: jest.fn() } });

    it('tunnels and attaches the transport with the tunnel socket when the server selects h2', async () => {
      mockProxyKey.mockReturnValue('http://proxy:8080');
      const tunnelSocket = { destroy: jest.fn() };
      mockTunnel.mockResolvedValue({ alpn: 'h2', socket: tunnelSocket });
      const config = proxied();

      await applyHttp2Transport({ config, mode: 'auto' });

      expect(mockTunnel).toHaveBeenCalled();
      expect(mockNegotiate).not.toHaveBeenCalled();
      expect(mockCreate).toHaveBeenCalledWith(
        expect.objectContaining({ proxyUri: 'http://proxy:8080', socket: tunnelSocket, lookup: undefined })
      );
      expect(tunnelSocket.destroy).not.toHaveBeenCalled();
    });

    it('destroys the tunnel socket and falls back when the server declines h2 (auto)', async () => {
      mockProxyKey.mockReturnValue('http://proxy:8080');
      const tunnelSocket = { destroy: jest.fn() };
      mockTunnel.mockResolvedValue({ alpn: 'http/1.1', socket: tunnelSocket });
      const config = proxied();

      await applyHttp2Transport({ config, mode: 'auto' });

      expect(tunnelSocket.destroy).toHaveBeenCalled();
      expect(mockCreate).not.toHaveBeenCalled();
      expect(config.transport).toBeUndefined();
    });

    it('reuses a pooled session without opening a new tunnel', async () => {
      mockProxyKey.mockReturnValue('http://proxy:8080');
      mockHasLive.mockReturnValue(true);
      const config = proxied();

      await applyHttp2Transport({ config, mode: 'http2' });

      expect(mockTunnel).not.toHaveBeenCalled();
      expect(mockCreate).toHaveBeenCalledWith(
        expect.objectContaining({ proxyUri: 'http://proxy:8080', socket: null })
      );
    });

    it('propagates a tunnel failure in forced http2 mode', async () => {
      mockProxyKey.mockReturnValue('http://proxy:8080');
      mockTunnel.mockRejectedValue(new Error('CONNECT refused'));
      const config = proxied();

      await expect(applyHttp2Transport({ config, mode: 'http2' })).rejects.toThrow('CONNECT refused');
      expect(mockCreate).not.toHaveBeenCalled();
    });

    it('falls back to HTTP/1.1 when the tunnel fails in auto mode', async () => {
      mockProxyKey.mockReturnValue('http://proxy:8080');
      mockTunnel.mockRejectedValue(new Error('CONNECT refused'));
      const config = proxied();

      await applyHttp2Transport({ config, mode: 'auto' });

      expect(mockCreate).not.toHaveBeenCalled();
      expect(config.transport).toBeUndefined();
    });
  });
});

describe('applyBasicAuthHeader (URL-derived auth marking)', () => {
  it('marks URL userinfo auth as host-bound and strips it from the URL', () => {
    const config: any = { url: 'https://user:p%40ss@api.test/x', headers: {} };
    expect(applyBasicAuthHeader(config)).toBe(true);
    expect(config.headers.Authorization).toBe(`Basic ${Buffer.from('user:p@ss').toString('base64')}`);
    expect(config.url).toBe('https://api.test/x'); // userinfo stripped
    expect(config.__urlDerivedAuth).toBe(true);
  });

  it('does NOT mark explicit config.auth as URL-derived', () => {
    const config: any = { url: 'https://api.test/x', auth: { username: 'u', password: 'p' }, headers: {} };
    expect(applyBasicAuthHeader(config)).toBe(true);
    expect(config.headers.Authorization).toBe(`Basic ${Buffer.from('u:p').toString('base64')}`);
    expect(config.__urlDerivedAuth).toBe(false);
  });

  it('returns false and marks nothing when there are no credentials', () => {
    const config: any = { url: 'https://api.test/x', headers: {} };
    expect(applyBasicAuthHeader(config)).toBe(false);
    expect(config.__urlDerivedAuth).toBeUndefined();
  });
});

describe('servers that require HTTP/1.1 (BRU-5215)', () => {
  it('tags an HTTP/2 request with its mode and server key, for the retry interceptor', async () => {
    mockNegotiate.mockResolvedValue({ httpVersion: 2 });
    const config = makeConfig();
    await applyHttp2Transport({ config, mode: 'auto' as any });
    expect(config.__brunoHttp2).toEqual({ mode: 'auto', serverToken: expect.stringMatching(/^[0-9a-f]{16}$/) });
  });

  it('does not tag an HTTP/1.1 request, and clears a stale tag', async () => {
    mockNegotiate.mockResolvedValue({ httpVersion: 1 });
    const config = makeConfig({ __brunoHttp2: { mode: 'auto', serverToken: 'old' } });
    await applyHttp2Transport({ config, mode: 'auto' as any });
    expect(config.__brunoHttp2).toBeUndefined();
  });

  it('a retry marked HTTP/1.1-required skips HTTP/2 and logs why', async () => {
    const timeline: any[] = [];
    const config = makeConfig({ __brunoHttp1Required: true });
    await applyHttp2Transport({ config, mode: 'auto' as any, timeline });
    expect(mockNegotiate).not.toHaveBeenCalled();
    expect(mockCreate).not.toHaveBeenCalled();
    expect(config.transport).toBeUndefined();
    expect(timeline.map((t) => t.message)).toContain('HTTP/1.1 selected: retrying because the server refused HTTP/2 with HTTP_1_1_REQUIRED');
    // the flag applies to this attempt only, so a redirect to another server negotiates normally
    expect(config.__brunoHttp1Required).toBeUndefined();
  });

  it('Auto: a remembered server uses HTTP/1.1, also through a proxy (no tunnel probe)', async () => {
    mockProxyKey.mockReturnValue('http://proxy:3128');
    mockHttp1Required.mockReturnValue(true);
    const config = makeConfig();
    await applyHttp2Transport({ config, mode: 'auto' as any });
    expect(mockHttp1Required).toHaveBeenCalledWith(expect.stringMatching(/^[0-9a-f]{16}$/));
    expect(mockTunnel).not.toHaveBeenCalled();
    expect(mockCreate).not.toHaveBeenCalled();
  });
});

describe('proxy credentials never reach the request config (readable from scripts)', () => {
  it('stores only an opaque server token, even when the proxy URI has a password', async () => {
    mockProxyKey.mockReturnValue('http://bruno:s3cret-pass@proxy:3128');
    mockTunnel.mockResolvedValue({ alpn: 'h2', protocol: 'TLSv1.3', socket: { destroy: jest.fn() } });
    const config = makeConfig();
    await applyHttp2Transport({ config, mode: 'auto' as any });
    expect(config.__brunoHttp2.serverToken).toMatch(/^[0-9a-f]{16}$/);
    const { transport, httpsAgent, ...rest } = config;
    expect(JSON.stringify(rest)).not.toContain('s3cret-pass');
  });

  it('different proxies give different tokens', async () => {
    mockTunnel.mockResolvedValue({ alpn: 'h2', protocol: 'TLSv1.3', socket: { destroy: jest.fn() } });
    mockProxyKey.mockReturnValue('http://a@proxy:3128');
    const a = makeConfig();
    await applyHttp2Transport({ config: a, mode: 'auto' as any });
    mockProxyKey.mockReturnValue('http://b@proxy:3128');
    const b = makeConfig();
    await applyHttp2Transport({ config: b, mode: 'auto' as any });
    expect(a.__brunoHttp2.serverToken).not.toBe(b.__brunoHttp2.serverToken);
  });
});

describe('Auto version check counts against the request timeout (BRU-5217)', () => {
  it('gives the check the request timeout, capped at 10 s, and 10 s with no timeout', async () => {
    mockNegotiate.mockResolvedValue({ httpVersion: 2 });
    await applyHttp2Transport({ config: makeConfig({ timeout: 2000 }), mode: 'auto' as any });
    expect(mockNegotiate).toHaveBeenLastCalledWith(expect.objectContaining({ timeoutMs: 2000 }));
    await applyHttp2Transport({ config: makeConfig({ timeout: 60000 }), mode: 'auto' as any });
    expect(mockNegotiate).toHaveBeenLastCalledWith(expect.objectContaining({ timeoutMs: 10000 }));
    await applyHttp2Transport({ config: makeConfig({ timeout: 0 }), mode: 'auto' as any });
    expect(mockNegotiate).toHaveBeenLastCalledWith(expect.objectContaining({ timeoutMs: 10000 }));
  });

  it('fails with the request timeout error when the check times out, instead of trying HTTP/1.1', async () => {
    mockNegotiate.mockResolvedValue({ httpVersion: 1, reason: 'ALPN probe failed (timed out)', timedOut: true });
    const config = makeConfig({ timeout: 2000 });
    await expect(applyHttp2Transport({ config, mode: 'auto' as any }))
      .rejects.toMatchObject({ code: 'ECONNABORTED', message: 'timeout of 2000ms exceeded' });
  });

  it('with no request timeout, a timed-out check still falls back to HTTP/1.1', async () => {
    mockNegotiate.mockResolvedValue({ httpVersion: 1, timedOut: true });
    const config = makeConfig({ timeout: 0 });
    await applyHttp2Transport({ config, mode: 'auto' as any });
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('a check that failed quickly (e.g. refused) falls back to HTTP/1.1 as before', async () => {
    mockNegotiate.mockResolvedValue({ httpVersion: 1, timedOut: false });
    const config = makeConfig({ timeout: 2000 });
    await applyHttp2Transport({ config, mode: 'auto' as any });
    expect(config.timeout).toBeGreaterThan(1900);
  });

  it('leaves the request only what is left of its timeout', async () => {
    jest.useFakeTimers({ now: 0 });
    mockNegotiate.mockImplementation(async () => {
      jest.setSystemTime(1500); // the check took 1.5 s
      return { httpVersion: 2 };
    });
    const config = makeConfig({ timeout: 2000 });
    await applyHttp2Transport({ config, mode: 'auto' as any });
    expect(config.timeout).toBe(500);
    jest.useRealTimers();
  });

  it('fails with the configured timeout when the check used up the whole budget (no 1 ms request)', async () => {
    jest.useFakeTimers({ now: 0 });
    mockNegotiate.mockImplementation(async () => {
      jest.setSystemTime(2000);
      return { httpVersion: 2 };
    });
    const config = makeConfig({ timeout: 2000 });
    await expect(applyHttp2Transport({ config, mode: 'auto' as any }))
      .rejects.toMatchObject({ code: 'ECONNABORTED', message: 'timeout of 2000ms exceeded' });
    jest.useRealTimers();
  });

  it('closes the proxy tunnel when the request times out', async () => {
    jest.useFakeTimers({ now: 0 });
    mockProxyKey.mockReturnValue('http://proxy:8080');
    const tunnelSocket = { destroy: jest.fn() };
    mockTunnel.mockImplementation(async () => {
      jest.setSystemTime(2000);
      return { alpn: 'h2', socket: tunnelSocket };
    });
    const config = makeConfig({ timeout: 2000, httpsAgent: { options: {}, proxy: { href: 'http://proxy:8080' }, connect: jest.fn() } });
    await expect(applyHttp2Transport({ config, mode: 'auto' as any }))
      .rejects.toMatchObject({ code: 'ECONNABORTED', message: 'timeout of 2000ms exceeded' });
    expect(tunnelSocket.destroy).toHaveBeenCalled();
    expect(mockCreate).not.toHaveBeenCalled();
    jest.useRealTimers();
  });

  it('a retry or redirect hop starts again from the full timeout', async () => {
    mockNegotiate.mockResolvedValue({ httpVersion: 1 });
    const config = makeConfig({ timeout: 300, __brunoRequestTimeout: 2000 });
    await applyHttp2Transport({ config, mode: 'http1' as any });
    expect(config.timeout).toBe(2000);
  });
});

describe('HTTP/1.1 retry flag is used once', () => {
  it('a redirect hop that copied the config negotiates HTTP/2 for its own server', async () => {
    mockNegotiate.mockResolvedValue({ httpVersion: 2 });
    const config = makeConfig({ __brunoHttp1Required: true });
    await applyHttp2Transport({ config, mode: 'auto' as any });
    expect(mockNegotiate).not.toHaveBeenCalled();

    const redirectHop = { ...config, url: 'https://other.example.com/' };
    await applyHttp2Transport({ config: redirectHop, mode: 'auto' as any });
    expect(mockNegotiate).toHaveBeenCalled();
    expect(mockCreate).toHaveBeenCalled();
  });
});
