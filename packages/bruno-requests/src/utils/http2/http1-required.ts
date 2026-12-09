import type { AxiosInstance } from 'axios';
import { HttpVersionMode } from '@usebruno/common';
import { closeSession } from './session-pool';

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
 * The fallback is cached by session key (origin + TLS identity + proxy),
 * stored in config.__brunoHttp2 by applyHttp2Transport.
 */

const NGHTTP2_HTTP_1_1_REQUIRED = 13;
const MEMORY_TTL_MS = 10 * 60 * 1000;

const http1RequiredUntil = new Map<string, number>();

export const rememberHttp1Required = (serverKey: string, ttlMs = MEMORY_TTL_MS): void => {
  http1RequiredUntil.set(serverKey, Date.now() + ttlMs);
};

export const isHttp1Required = (serverKey: string): boolean => {
  const until = http1RequiredUntil.get(serverKey);
  if (until === undefined) return false;
  if (until > Date.now()) return true;
  http1RequiredUntil.delete(serverKey);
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

const requiresHttp1Error = (error: any, message: string): Promise<never> => {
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
  const http2 = config?.__brunoHttp2 as { mode: HttpVersionMode; cacheKey: string } | undefined;
  if (!http2 || !isHttp11RequiredError(error)) {
    return undefined;
  }

  if (http2.mode !== HttpVersionMode.Auto) {
    return requiresHttp1Error(error, 'The server requires HTTP/1.1 for this request (HTTP_1_1_REQUIRED). Use Auto or HTTP/1.1.');
  }

  rememberHttp1Required(http2.cacheKey);
  closeSession(http2.cacheKey);

  // Retry once per server: a second refusal from the same server is reported, not retried again.
  if (config.__brunoHttp1RetriedFor === http2.cacheKey || !canResendBody) {
    return requiresHttp1Error(error, 'The server requires HTTP/1.1 for this request (HTTP_1_1_REQUIRED). The request body could not be resent automatically; send the request again and it will use HTTP/1.1.');
  }

  config.metadata?.timeline?.push({ timestamp: new Date(), type: 'info', message: 'The server refused HTTP/2 with HTTP_1_1_REQUIRED; retrying over HTTP/1.1' });
  config.__brunoHttp1RetriedFor = http2.cacheKey;
  config.__brunoHttp1Required = true;
  // Drop the HTTP/2 transport: bru.sendRequest sets it up once and does not run setup again on a retry.
  if ((config.transport as { __bruno_http2?: boolean } | undefined)?.__bruno_http2) {
    delete config.transport;
  }
  return instance(config);
};
