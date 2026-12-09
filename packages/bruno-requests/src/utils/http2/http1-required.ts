import type { AxiosInstance } from 'axios';
import { HttpVersionMode } from '@usebruno/common';
import { closeSessionByToken } from './session-pool';

/**
 * Handle HTTP/1.1 fallback when a server returns HTTP_1_1_REQUIRED.
 *
 * IIS can negotiate HTTP/2 during the TLS handshake but reject requests
 * that require Windows authentication with error code 13 (RST_STREAM or GOAWAY).
 *
 * - Auto: close the HTTP/2 session, cache the fallback, and retry once over
 *   HTTP/1.1. Subsequent requests use HTTP/1.1 until the cache expires.
 * - Forced HTTP/2: return an error without retrying.
 *
 * The fallback is cached per server (origin + TLS identity + proxy), identified by an opaque
 * token that applyHttp2Transport stores in config.__brunoHttp2 (never the raw key, which can
 * contain proxy credentials and is readable from scripts).
 */

const NGHTTP2_HTTP_1_1_REQUIRED = 13;
export const HTTP1_REQUIRED_TTL_MS = 10 * 60 * 1000;

const http1RequiredUntil = new Map<string, number>();

export const rememberHttp1Required = (serverToken: string, ttlMs = HTTP1_REQUIRED_TTL_MS): void => {
  http1RequiredUntil.set(serverToken, Date.now() + ttlMs);
};

export const isHttp1Required = (serverToken: string): boolean => {
  const until = http1RequiredUntil.get(serverToken);
  if (until === undefined) return false;
  if (until > Date.now()) return true;
  http1RequiredUntil.delete(serverToken);
  return false;
};

export const clearHttp1Required = (): void => http1RequiredUntil.clear();

/** Error code 13 from a stream reset (rstCode) or a GOAWAY ("Session closed with error code 13"). */
export const isHttp11RequiredError = (error: any): boolean => {
  if (!error) return false;
  const rstCode = error.rstCode ?? error.request?.rstCode ?? error.response?.request?.rstCode;
  if (rstCode === NGHTTP2_HTTP_1_1_REQUIRED) return true;
  const message = String(error.message || '');
  return /NGHTTP2_HTTP_1_1_REQUIRED/.test(message) || /Session closed with error code 13\b/.test(message);
};

const rejectAsHttp1Required = (error: any, message: string): Promise<never> => {
  error.code = 'ERR_HTTP2_HTTP_1_1_REQUIRED';
  error.message = message;
  return Promise.reject(error);
};

/**
 * Handle an HTTP_1_1_REQUIRED error from a request sent over the HTTP/2 transport.
 * Returns the retry (or the rejection to return), or undefined when the error is not this case.
 */
export const fallBackToHttp1 = (instance: AxiosInstance, error: any, canResendBody: boolean): Promise<any> | undefined => {
  const config = error?.config;
  const http2 = config?.__brunoHttp2 as { mode: HttpVersionMode; serverToken: string } | undefined;
  if (!http2 || !isHttp11RequiredError(error)) {
    return undefined;
  }

  if (http2.mode !== HttpVersionMode.Auto) {
    return rejectAsHttp1Required(error, 'The server requires HTTP/1.1 for this request (HTTP_1_1_REQUIRED). Use Auto or HTTP/1.1.');
  }

  rememberHttp1Required(http2.serverToken);
  closeSessionByToken(http2.serverToken);

  // Retry once per server: a second refusal from the same server is reported, not retried again.
  if (config.__brunoHttp1RetriedFor === http2.serverToken || !canResendBody) {
    return rejectAsHttp1Required(error, 'The server requires HTTP/1.1 for this request (HTTP_1_1_REQUIRED). The request body could not be resent automatically; send the request again and it will use HTTP/1.1.');
  }

  config.metadata?.timeline?.push({ timestamp: new Date(), type: 'info', message: 'The server refused HTTP/2 with HTTP_1_1_REQUIRED; retrying over HTTP/1.1' });
  config.__brunoHttp1RetriedFor = http2.serverToken;
  config.__brunoHttp1Required = true;
  // bru.sendRequest does not run setup again on a retry, so reset the full
  // request timeout, and no HTTP/2 transport.
  if (config.__brunoRequestTimeout !== undefined) {
    config.timeout = config.__brunoRequestTimeout;
  }
  if ((config.transport as { __bruno_http2?: boolean } | undefined)?.__bruno_http2) {
    delete config.transport;
  }
  return instance(config);
};
