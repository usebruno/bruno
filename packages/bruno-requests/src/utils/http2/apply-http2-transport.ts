import { URL } from 'node:url';
import type { Duplex } from 'node:stream';
import type { LookupFunction } from 'node:net';
import { createHttp2Transport } from './create-http2-transport';
import { negotiateHttpVersion, canUseHttp2 } from './negotiate-http-version';
import { isHttp1Required, HTTP1_REQUIRED_TTL_MS } from './http1-required';
import { hasLiveSession, getSessionKey, sessionToken, type TimelineEntry } from './session-pool';
import { proxyKeyFor, redactProxyUri, connectThroughProxy } from './proxy-tunnel';
import { bracketIpv6 } from './tls-connect-options';
import { HttpVersionMode } from '@usebruno/common';

export type Http2TransportConfig = {
  url?: string;
  auth?: { username?: string; password?: string } | null;
  headers?: Record<string, unknown> & { set?: (name: string, value: unknown) => void };
  httpsAgent?: { options?: Record<string, unknown> } | null;
  // Proxy agent for cleartext requests (http://). Used only to detect a configured proxy.
  httpAgent?: unknown;
  lookup?: LookupFunction;
  transport?: unknown;
  // Set when the Authorization header was derived from URL userinfo, so they aren't forwarded to a different host on redirects.
  __urlDerivedAuth?: boolean;
  __ipv6ZoneInfo?: { ipv6HostWithZone?: string };
  // Set by the retry interceptor after the server answered h2 with HTTP_1_1_REQUIRED: send this attempt over HTTP/1.1.
  __brunoHttp1Required?: boolean;
  // Server key of the HTTP/1.1 retry already made for this request, so it is retried once per server.
  __brunoHttp1RetriedFor?: string;
  // Set when the HTTP/2 transport is used, so the retry interceptor knows the mode and the server's cache/session key.
  __brunoHttp2?: { mode: HttpVersionMode; serverToken: string };
  // axios request timeout (ms, 0 = none). Auto's version check counts against it.
  timeout?: number;
  // The request timeout as set by the user, kept so a retry or redirect hop starts from the full budget.
  __brunoRequestTimeout?: number;
};

const sessionTokenForUrl = (
  url: URL,
  tlsOptions: Record<string, unknown>,
  proxyKey: string | null,
  ipv6HostWithZone?: string
): string => {
  const port = Number(url.port) || (url.protocol === 'https:' ? 443 : 80);
  return sessionToken(
    getSessionKey({
      origin: `${url.protocol}//${bracketIpv6(url.hostname)}:${port}`,
      tlsOptions,
      proxyUri: proxyKey,
      ipv6HostWithZone
    } as any)
  );
};

export type ApplyHttp2TransportParams = {
  config: Http2TransportConfig;
  mode: HttpVersionMode | undefined;
  agentOptions?: Record<string, unknown>;
  timeline?: TimelineEntry[] | null;
};

/** The resolved HTTP version plus the metadata the timeline reports. */
type HttpVersionSelection = {
  httpVersion: number;
  socket: Duplex | null;
  reason?: string;
  offered?: string[];
  alpn?: string | null;
  timedOut?: boolean;
};

// Auto's version check never waits longer than this, even with no request timeout.
const MAX_VERSION_CHECK_MS = 10_000;

/**
 * Auto's version check runs before axios starts the request timeout, so it must fit inside that
 * timeout instead of adding to it. Returns the check's own time limit.
 */
const versionCheckTimeout = (requestTimeoutMs: number): number =>
  requestTimeoutMs > 0 ? Math.min(requestTimeoutMs, MAX_VERSION_CHECK_MS) : MAX_VERSION_CHECK_MS;

const requestTimeoutError = (config: Http2TransportConfig, timeoutMs: number): Error =>
  Object.assign(new Error(`timeout of ${timeoutMs}ms exceeded`), { code: 'ECONNABORTED', config });

/**
 * Convert axios's auth configuration into a Basic Authorization header.
 *
 * Axios normally sets this on its HTTP/1.1 ClientRequest, but the HTTP/2
 * transport bypasses that path, so the header has to be built explicitly.
 */
export const applyBasicAuthHeader = (config: Http2TransportConfig): boolean => {
  if (!config) return false;

  let username: string | undefined;
  let password = '';
  let urlDerived = false;

  if (config.auth && typeof config.auth === 'object') {
    username = config.auth.username || '';
    password = config.auth.password || '';
  } else if (typeof config.url === 'string') {
    try {
      const url = new URL(config.url);

      if (url.username || url.password) {
        username = decodeURIComponent(url.username);
        password = decodeURIComponent(url.password);

        url.username = '';
        url.password = '';
        config.url = url.toString();
        urlDerived = true;
      }
    } catch {
      return false;
    }
  }

  if (username === undefined) return false;

  // Track credentials from the URL so they aren't forwarded to a different host on redirects.
  config.__urlDerivedAuth = urlDerived;

  const credentials = Buffer.from(`${username}:${password}`).toString('base64');
  const authorization = `Basic ${credentials}`;
  if (typeof config.headers?.set === 'function') {
    config.headers.set('Authorization', authorization);
  } else {
    config.headers = {
      ...config.headers,
      Authorization: authorization
    };
  }
  delete config.auth;
  return true;
};

const negotiateHttp2ThroughProxy = async ({
  url,
  config,
  mode,
  tlsOptions,
  proxyKey,
  timeoutMs
}: {
  url: URL;
  config: Http2TransportConfig;
  mode: HttpVersionMode;
  tlsOptions: Record<string, unknown>;
  proxyKey: string;
  timeoutMs: number;
}): Promise<HttpVersionSelection> => {
  const port = Number(url.port) || 443;
  const origin = `${url.protocol}//${bracketIpv6(url.hostname)}:${port}`;
  const safeProxy = redactProxyUri(proxyKey);
  const offered = mode === HttpVersionMode.Auto ? ['h2', 'http/1.1'] : ['h2'];

  // A pooled session already proved the proxy speaks h2; skip a wasteful tunnel.
  if (hasLiveSession({ origin, tlsOptions, proxyUri: proxyKey, ipv6HostWithZone: config.__ipv6ZoneInfo?.ipv6HostWithZone })) {
    return { httpVersion: 2, socket: null, reason: `reusing pooled HTTP/2 session via ${safeProxy}`, alpn: null };
  }

  try {
    const tunnel = await connectThroughProxy({
      agent: config.httpsAgent as any,
      hostname: url.hostname,
      port,
      tlsOptions,
      alpnProtocols: offered,
      timeoutMs
    });

    const alpn = tunnel.alpn || null;

    if (alpn === 'h2') {
      return {
        httpVersion: 2,
        socket: tunnel.socket,
        reason: `proxy tunnel via ${safeProxy}: server chose h2 (${tunnel.protocol})`,
        offered,
        alpn
      };
    }

    // Server declined h2 over the tunnel, drop the socket.
    tunnel.socket.destroy();

    if (mode === HttpVersionMode.Http2) {
      throw Object.assign(
        new Error(`HTTP/2 was forced but the server did not negotiate h2 through ${safeProxy} (ALPN: ${alpn || 'none'})`),
        { code: 'ERR_H2_NOT_NEGOTIATED' }
      );
    }

    return {
      httpVersion: 1,
      socket: null,
      reason: `proxy tunnel via ${safeProxy}: server chose ${alpn || 'none'}; using HTTP/1.1`,
      offered,
      alpn
    };
  } catch (error) {
    // In forced http2 mode a tunnel failure is fatal; in auto it falls back.
    if (mode === HttpVersionMode.Http2) throw error;
    return {
      httpVersion: 1,
      socket: null,
      reason: `proxy tunnel via ${safeProxy} failed (${(error as Error).message}); using HTTP/1.1`,
      offered,
      alpn: null,
      timedOut: (error as { code?: string })?.code === 'ETIMEDOUT'
    };
  }
};

const selectHttpVersion = async ({
  url,
  config,
  mode,
  tlsOptions,
  proxyKey,
  timeoutMs
}: {
  url: URL | null;
  config: Http2TransportConfig;
  mode: HttpVersionMode;
  tlsOptions: Record<string, unknown>;
  proxyKey: string | null;
  timeoutMs: number;
}): Promise<HttpVersionSelection> => {
  // The server answered h2 with HTTP_1_1_REQUIRED earlier: stay on HTTP/1.1 (direct or proxied).
  if (mode === HttpVersionMode.Auto && url?.protocol === 'https:' && isHttp1Required(sessionTokenForUrl(url, tlsOptions, proxyKey, config.__ipv6ZoneInfo?.ipv6HostWithZone))) {
    return { httpVersion: 1, socket: null, reason: `this server refused HTTP/2 earlier with HTTP_1_1_REQUIRED; using HTTP/1.1 for ${Math.round(HTTP1_REQUIRED_TTL_MS / 60000)} min` };
  }

  const isProxiedHttps = proxyKey && url?.protocol === 'https:';

  if (isProxiedHttps && url) {
    return negotiateHttp2ThroughProxy({ url, config, mode, tlsOptions, proxyKey: proxyKey as string, timeoutMs });
  }

  const decision = await negotiateHttpVersion({
    url: config.url as string,
    mode,
    tlsOptions,
    lookup: config.lookup,
    proxyUri: proxyKey,
    ipv6HostWithZone: config.__ipv6ZoneInfo?.ipv6HostWithZone,
    timeoutMs
  });

  return { ...decision, socket: null };
};

const logHttpVersionDecision = (timeline: TimelineEntry[], decision: HttpVersionSelection): void => {
  const { httpVersion, reason, offered, alpn } = decision;

  if (offered?.length) {
    timeline.push({
      timestamp: new Date(),
      type: 'tls',
      message: `ALPN: offered ${offered.join(', ')} · server accepted ${alpn || 'none'}`
    });
  }

  timeline.push({
    timestamp: new Date(),
    type: 'info',
    message: `HTTP/${httpVersion === 2 ? '2' : '1.1'} selected${reason ? ` (${reason})` : ''}`
  });
};

/**
 * Negotiate the HTTP version and attach the custom transport when HTTP/2 is selected.
 */
export const applyHttp2Transport = async ({
  config,
  mode,
  agentOptions,
  timeline
}: ApplyHttp2TransportParams): Promise<void> => {
  // Remove an HTTP/2 transport left over from a previous redirect hop
  if ((config.transport as { __bruno_http2?: boolean } | undefined)?.__bruno_http2) {
    delete config.transport;
  }
  delete config.__brunoHttp2;
  // A retry or redirect hop starts again from the full request timeout.
  if (config.__brunoRequestTimeout !== undefined) config.timeout = config.__brunoRequestTimeout;

  if (!canUseHttp2(mode)) return;

  if (config.__brunoHttp1Required) {
    delete config.__brunoHttp1Required;
    timeline?.push({ timestamp: new Date(), type: 'info', message: 'HTTP/1.1 selected: retrying because the server refused HTTP/2 with HTTP_1_1_REQUIRED' });
    return;
  }

  let url: URL | null = null;
  try {
    url = new URL(config.url || '');
  } catch {
    url = null;
  }

  // h2c is not supported through a proxy. Forced HTTP/2 fails.
  // auto mode falls back to HTTP/1.1.
  const isCleartext = url?.protocol === 'http:';
  if (isCleartext && (proxyKeyFor(config.httpsAgent) || proxyKeyFor(config.httpAgent))) {
    // Don't silently downgrade when HTTP/2 is explicitly requested.
    if (mode === HttpVersionMode.Http2) {
      const error = Object.assign(
        new Error(
          'HTTP/2 was forced but cannot be used for a cleartext (http://) request through a proxy '
          + '(h2c is not supported over a forward proxy). Use "auto" to allow HTTP/1.1, or use an https:// URL.'
        ),
        { code: 'ERR_H2_CLEARTEXT_PROXY_UNSUPPORTED' }
      );
      timeline?.push({ timestamp: new Date(), type: 'error', message: error.message });
      throw error;
    }
    timeline?.push({
      timestamp: new Date(),
      type: 'info',
      message: 'HTTP/1.1 selected (cleartext request through a proxy; h2c tunnelling is not supported)'
    });
    return;
  }

  const tlsOptions = agentOptions ?? config.httpsAgent?.options ?? {};
  const proxyKey = proxyKeyFor(config.httpsAgent);

  if (config.__brunoRequestTimeout === undefined) config.__brunoRequestTimeout = Number(config.timeout) || 0;
  const requestTimeout = config.__brunoRequestTimeout;
  const checkStartedAt = Date.now();

  const decision = await selectHttpVersion({
    url, config, mode: mode as HttpVersionMode, tlsOptions, proxyKey, timeoutMs: versionCheckTimeout(requestTimeout)
  });

  if (timeline) logHttpVersionDecision(timeline, decision);

  if (requestTimeout > 0) {
    // The server did not answer within the request timeout: fail now instead of trying HTTP/1.1 against it.
    if (decision.timedOut) throw requestTimeoutError(config, requestTimeout);
    // Leave the request only what is left of its timeout.
    const remaining = requestTimeout - (Date.now() - checkStartedAt);
    if (remaining <= 0) {
      // proxy tunnel that was opened for the version check. close it to avoid leaking sockets.
      decision.socket?.destroy();
      throw requestTimeoutError(config, requestTimeout);
    }
    config.timeout = remaining;
  }

  if (decision.httpVersion !== 2) return;

  // Tag the transport so the redirect cleanup can only clen the http2 added transport
  config.transport = Object.assign(
    createHttp2Transport({
      tlsOptions,
      // When tunnelling, DNS/connect happens on the proxy side; skip the custom lookup.
      lookup: proxyKey ? undefined : config.lookup,
      proxyUri: proxyKey,
      ipv6HostWithZone: config.__ipv6ZoneInfo?.ipv6HostWithZone,
      socket: decision.socket,
      timeline
    }),
    { __bruno_http2: true }
  ) as unknown;

  if (url) {
    config.__brunoHttp2 = { mode: mode as HttpVersionMode, serverToken: sessionTokenForUrl(url, tlsOptions, proxyKey, config.__ipv6ZoneInfo?.ipv6HostWithZone) };
  }

  if (applyBasicAuthHeader(config) && timeline) {
    timeline.push({
      timestamp: new Date(),
      type: 'info',
      message: 'HTTP/2: Authorization header built from auth option / URL credentials (axios drops these on h2)'
    });
  }
};
