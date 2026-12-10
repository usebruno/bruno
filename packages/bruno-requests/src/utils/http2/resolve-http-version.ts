import { HttpVersionMode, isHttpVersionMode } from '@usebruno/common';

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
