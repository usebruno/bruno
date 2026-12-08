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

type CollectionHttpConfig = {
  http?: { version?: string | null } | null;
  graphql?: { httpVersion?: string | null } | null;
} | null | undefined;

export const getCollectionHttpVersion = (brunoConfig: CollectionHttpConfig, requestMode?: string | null): string | undefined => {
  const version = requestMode === 'graphql' ? brunoConfig?.graphql?.httpVersion : brunoConfig?.http?.version;
  return version ?? undefined;
};
