import { HttpVersionMode, isHttpVersionMode } from '@usebruno/common';
import { isHttp2UnsupportedError } from './create-http2-transport';

/**
 * Resolve the HTTP version in order: collection, then app preference.
 * Skip inherited or invalid values. Default to HTTP/1 if none is set.
 */
export const resolveHttpVersion = (
  collectionHttpVersion?: string | null,
  fallback?: string | null
): HttpVersionMode => {
  if (isHttpVersionMode(collectionHttpVersion)) {
    return collectionHttpVersion;
  }

  if (isHttpVersionMode(fallback)) {
    return fallback;
  }

  return HttpVersionMode.Http1;
};

type CollectionHttpConfig = {
  requestSettings?: {
    http?: { httpVersion?: string | null } | null;
    graphql?: { httpVersion?: string | null } | null;
  } | null;
} | null | undefined;

export const getCollectionHttpVersion = (brunoConfig: CollectionHttpConfig, requestMode?: string | null): string | undefined => {
  const settings = brunoConfig?.requestSettings;
  const version = requestMode === 'graphql' ? settings?.graphql?.httpVersion : settings?.http?.httpVersion;
  return version ?? undefined;
};

export type ResolveRequestHttpVersionParams = {
  /** The request uses NTLM auth (its own or inherited). */
  usesNtlm?: boolean;
  /** An explicit override that wins over settings, e.g. the CLI's --http-version. */
  override?: string | null;
  collectionHttpVersion?: string | null;
  fallback?: string | null;
};

export const resolveRequestHttpVersion = ({
  usesNtlm = false,
  override = null,
  collectionHttpVersion,
  fallback
}: ResolveRequestHttpVersionParams): HttpVersionMode => {
  if (usesNtlm) {
    return HttpVersionMode.Http1;
  }
  if (override) {
    return override as HttpVersionMode;
  }
  return resolveHttpVersion(collectionHttpVersion, fallback);
};

/** The version a request is sent with, and the setting it came from: the collection's, else the app preference. */
export type RequestHttpVersion = { mode: HttpVersionMode; source: 'collection' | 'app' };

/** Where a request's HTTP version came from: the collection's setting when it sets one, else the app preference. */
export const resolveHttpVersionSource = (collectionHttpVersion?: string | null): RequestHttpVersion['source'] => {
  if (isHttpVersionMode(collectionHttpVersion)) {
    return 'collection';
  }

  return 'app';
};

/** For a request sent over HTTP/2 that failed because the server doesn't support it: the setting to change. */
export const getHttpVersionError = (
  httpVersion: RequestHttpVersion | null | undefined,
  error: unknown
): { source: RequestHttpVersion['source'] } | undefined => {
  if (httpVersion?.mode !== HttpVersionMode.Http2) {
    return undefined;
  }

  if (!isHttp2UnsupportedError(error)) {
    return undefined;
  }

  return { source: httpVersion.source };
};
