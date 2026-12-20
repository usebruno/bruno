import http from 'node:http';
import http2 from 'node:http2';
import type { LookupFunction } from 'node:net';
import type { Duplex } from 'node:stream';
import { acquireSession, type TimelineEntry } from './session-pool';
import { buildHttp2RequestHeaders } from './headers';
import { bracketIpv6 } from './tls-connect-options';
import type { BrunoTlsOptions } from './tls-connect-options';

/**
 * Custom HTTP/2 transport for Axios.
 *
 * Uses our session pool instead of Axios's built-in HTTP/2 transport.
 * The HTTP version is selected before the request, so config.httpVersion
 * must remain unset for Axios to use config.transport.
 */

export type CreateHttp2TransportParams = {
  tlsOptions?: object;
  /** Custom DNS lookup for the direct path; skipped when tunnelling (the proxy resolves the origin). */
  lookup?: LookupFunction;
  proxyUri?: string | null;
  ipv6HostWithZone?: string;
  /** A pre-connected socket (proxy tunnel or ALPN probe) to seed the FIRST session only; single-use. */
  socket?: Duplex | null;
  idleMs?: number;
  timeline?: TimelineEntry[] | null;
};

type AxiosTransportOptions = {
  protocol: string;
  hostname: string;
  port?: number | string;
  method?: string;
  path?: string;
  headers?: Record<string, unknown>;
};

type Http2ResponseStream = http2.ClientHttp2Stream & {
  headers: http2.IncomingHttpHeaders;
  statusCode: number;
  statusMessage: string;
  httpVersion: string;
  httpVersionMajor: number;
  httpVersionMinor: number;
  protocol: string;
  host?: string;
  path?: string;
  res?: Http2ResponseStream;
};

type ResponseCallback = (response: Http2ResponseStream) => void;

const RST_CODE_NAMES: Record<number, string> = {
  0: 'NO_ERROR',
  1: 'PROTOCOL_ERROR',
  2: 'INTERNAL_ERROR',
  3: 'FLOW_CONTROL_ERROR',
  4: 'SETTINGS_TIMEOUT',
  5: 'STREAM_CLOSED',
  6: 'FRAME_SIZE_ERROR',
  7: 'REFUSED_STREAM',
  8: 'CANCEL',
  9: 'COMPRESSION_ERROR',
  10: 'CONNECT_ERROR',
  11: 'ENHANCE_YOUR_CALM',
  12: 'INADEQUATE_SECURITY',
  13: 'HTTP_1_1_REQUIRED'
};

/**
 * Error codes set when a request sent over HTTP/2 fails because the server does not support
 * HTTP/2, or refused it for this request. For each, changing the HTTP version is the fix.
 */
export const HTTP2_UNSUPPORTED_ERROR_CODES = [
  'ERR_HTTP2_NOT_SUPPORTED', // refused h2 during the TLS handshake
  'ERR_HTTP2_PROTOCOL_ERROR', // protocol error before any response
  'ERR_H2_NOT_NEGOTIATED', // no h2 through a proxy tunnel
  'ERR_HTTP2_HTTP_1_1_REQUIRED' // HTTP_1_1_REQUIRED with HTTP/2 forced (http1-required)
] as const;

export const isHttp2UnsupportedError = (error: unknown): boolean => {
  const code = (error as { code?: unknown } | null | undefined)?.code;
  return typeof code === 'string' && (HTTP2_UNSUPPORTED_ERROR_CODES as readonly string[]).includes(code);
};

const ALPN_REFUSED = /NO_APPLICATION_PROTOCOL|no application protocol/i;
const HTTP2_NOT_SUPPORTED_MESSAGE = 'The server does not support HTTP/2. Use Auto or HTTP/1.1.';
const HTTP2_PROTOCOL_ERROR_MESSAGE = 'HTTP/2 protocol error before any response. The server probably does not support HTTP/2. Use Auto or HTTP/1.1.';

const isProtocolError = (err: any): boolean => err?.code === 'ERR_HTTP2_ERROR' && err.message === 'Protocol error';

// beforeResponse: no response headers yet, so a protocol error means the server likely doesn't speak HTTP/2.
export const clarifyHttp2Error = (err: any, beforeResponse = false): void => {
  if (beforeResponse && isProtocolError(err)) {
    err.code = 'ERR_HTTP2_PROTOCOL_ERROR';
    err.message = HTTP2_PROTOCOL_ERROR_MESSAGE;
    return;
  }
  if (!err || err.code !== 'ERR_HTTP2_STREAM_CANCEL' || !err.cause) return;

  const cause = err.cause;
  if (cause.name === 'AbortError' || cause.code === 'ABORT_ERR') return;
  if (ALPN_REFUSED.test(`${cause.code ?? ''} ${cause.message ?? ''}`)) {
    err.code = 'ERR_HTTP2_NOT_SUPPORTED';
    err.message = HTTP2_NOT_SUPPORTED_MESSAGE;
    return;
  }
  if (beforeResponse && isProtocolError(cause)) {
    err.code = 'ERR_HTTP2_PROTOCOL_ERROR';
    err.message = HTTP2_PROTOCOL_ERROR_MESSAGE;
    return;
  }

  if (cause.code) err.code = cause.code;
  if (cause.message) err.message = cause.message;
};

/**
 * Add the response fields Axios expects from an HTTP/1.1 IncomingMessage.
 */
const prepareHttp2Response = (
  stream: http2.ClientHttp2Stream,
  responseHeaders: http2.IncomingHttpHeaders,
  options: AxiosTransportOptions
): Http2ResponseStream => {
  const status = Number(responseHeaders[http2.constants.HTTP2_HEADER_STATUS]);

  const headers = { ...responseHeaders };
  delete headers[http2.constants.HTTP2_HEADER_STATUS];

  const response = stream as Http2ResponseStream;

  response.headers = headers;
  response.statusCode = status;
  response.statusMessage = http.STATUS_CODES[status] || '';
  response.httpVersion = '2.0';
  response.httpVersionMajor = 2;
  response.httpVersionMinor = 0;
  response.protocol = options.protocol;
  response.host = options.hostname;
  response.path = options.path;
  response.res = response;

  return response;
};

/**
 * Handle streams that close before receiving response headers.
 *
 * Some stream resets emit 'close' without an error. Convert these
 * into errors so Axios doesn't wait indefinitely for a response.
 */
const handleStreamEvents = (
  stream: http2.ClientHttp2Stream,
  options: AxiosTransportOptions,
  onResponse: ResponseCallback
): void => {
  let settled = false; // a response or an error has been seen (close-before-headers guard)
  let responseReceived = false; // response headers arrived. axios is now reading the body
  let endedCleanly = false; // the readable ended (END_STREAM received), the body is complete
  let errored = false; // an error was already emitted, so close must not emit another

  stream.once('error', (err: any) => {
    const beforeResponse = !settled; // no response headers and no earlier error yet
    clarifyHttp2Error(err, beforeResponse);
    settled = true;
    errored = true;
    if (err && err.rstCode == null && stream.rstCode != null) {
      err.rstCode = stream.rstCode;
    }
  });

  stream.once('response', (headers) => {
    settled = true;
    responseReceived = true;
    onResponse(prepareHttp2Response(stream, headers, options));
  });

  const emitTruncated = () => {
    const resetCode = stream.rstCode ?? 0;
    const suffix = resetCode ? `, RST_STREAM ${RST_CODE_NAMES[resetCode] ?? String(resetCode)}` : '';
    stream.emit('error', Object.assign(
      new Error(`HTTP/2 response truncated (stream closed before END_STREAM${suffix})`),
      { code: 'ERR_HTTP2_RESPONSE_TRUNCATED', rstCode: resetCode }
    ));
  };

  // Node can emit 'end' even when a stream is closed before the full response is received.
  // Emit an error before Axios handles 'end' to prevent returning a partial response as successful.
  // Treat streams closed with NO_ERROR as complete.
  stream.once('end', () => {
    endedCleanly = !(stream.closed && stream.rstCode);
    if (!endedCleanly && responseReceived && !errored) emitTruncated();
  });

  stream.once('close', () => {
    if (!settled) {
      // Closed before any response headers: a reset mid-handshake. Surface it so Axios doesn't hang.
      settled = true;
      const resetCode = stream.rstCode ?? 0;
      const error = Object.assign(
        new Error(
          `HTTP/2 stream closed before a response (RST_STREAM ${RST_CODE_NAMES[resetCode] ?? String(resetCode)})`
        ),
        {
          code: 'ERR_HTTP2_STREAM_CLOSED_EARLY',
          rstCode: resetCode
        }
      );
      stream.emit('error', error);
      return;
    }

    // Headers were received, but the stream closed before the response completed.
    // Emit an error so Axios rejects the truncated response instead of treating it as successful.
    if (errored) return;

    if (responseReceived && !endedCleanly) emitTruncated();
  });
};

/**
 * Create an Axios-compatible transport backed by the HTTP/2 session pool.
 */
export function createHttp2Transport(params: CreateHttp2TransportParams) {
  const {
    tlsOptions,
    lookup,
    proxyUri = null,
    ipv6HostWithZone,
    idleMs,
    timeline
  } = params;

  // A handed-off socket can only be used when creating the first session.
  let pendingSocket = params.socket || null;

  const createConnection = pendingSocket
    ? () => {
        const socket = pendingSocket as Duplex;
        pendingSocket = null;
        return socket;
      }
    : undefined;

  return {
    request(
      options: AxiosTransportOptions,
      onResponse: ResponseCallback
    ): http2.ClientHttp2Stream {
      const port = Number(options.port) || (options.protocol === 'https:' ? 443 : 80);
      const origin = `${options.protocol}//${bracketIpv6(options.hostname)}:${port}`;
      const url = `${origin}${options.path || '/'}`;

      const { headers } = buildHttp2RequestHeaders({
        method: options.method || 'GET',
        url,
        headers: options.headers
      });

      const seededConnection = pendingSocket ? createConnection : undefined;

      const { pooled, reused } = acquireSession({
        origin,
        tlsOptions: tlsOptions as BrunoTlsOptions,
        lookup,
        proxyUri,
        ipv6HostWithZone,
        createConnection: seededConnection,
        idleMs,
        timeline
      });

      // If the pool reused a session, the handed-off tunnel/probe socket is never consumed by
      // createConnection, destroy it so it doesn't leak.
      if (reused && pendingSocket) {
        pendingSocket.destroy();
        pendingSocket = null;
      }

      // Keep the writable side open so Axios can send a body with any method.
      const stream = pooled.request(headers, { endStream: false });

      handleStreamEvents(stream, options, onResponse);

      return stream;
    }
  };
}
