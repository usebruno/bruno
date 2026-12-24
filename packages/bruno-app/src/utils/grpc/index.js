import { getAllVariables } from 'utils/collections';
import { interpolateUrl } from 'utils/url';

/**
 * Resolve a gRPC endpoint against the variables in scope.
 * @param {string} url - The raw, un-interpolated endpoint
 * @param {Object} collection - The collection the item belongs to
 * @param {Object} item - The request item
 * @returns {string|null} The resolved endpoint, or null when there is none to connect to
 */
export const resolveGrpcEndpoint = (url, collection, item) => {
  if (typeof url !== 'string') return null;
  if (!url.trim()) return null;

  return interpolateUrl({ url, variables: getAllVariables(collection, item) }).trim() || null;
};
