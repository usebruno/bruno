import { interpolate } from '@usebruno/common';
import { DEFAULT_SCHEME, hasExplicitScheme } from '@usebruno/common/utils';
import { version as appVersion } from '../../../package.json';

/**
 * Tags a docs URL with the running app version, e.g. /docs/ai -> /docs/ai?version=2.0.0.
 */
export const getDocsUrlWithVersion = (url) => {
  const separator = url.includes('?') ? '&' : '?';
  return `${url}${separator}version=${appVersion}`;
};

const hasLength = (str) => {
  if (!str || !str.length) {
    return false;
  }

  str = str.trim();

  return str.length > 0;
};

const hasResolvablePathParamValue = (pathParam) => {
  if (!pathParam || pathParam.enabled === false) {
    return false;
  }

  const { value } = pathParam;

  if (value === null || value === undefined) {
    return false;
  }

  if (typeof value === 'string' && !hasLength(value)) {
    return false;
  }

  return true;
};

export const parsePathParams = (url) => {
  let uri = url.slice();

  if (!uri || !uri.length) {
    return [];
  }

  if (!uri.startsWith('http://') && !uri.startsWith('https://')) {
    uri = `http://${uri}`;
  }

  let paths;

  try {
    uri = new URL(uri);
    paths = uri.pathname.split('/');
  } catch (e) {
    paths = uri.split('/');
  }

  // Enhanced: also match :param inside parentheses and/or quotes
  const foundParams = new Set();
  paths.forEach((segment) => {
    // traditional path parameters
    if (segment.startsWith(':')) {
      const name = segment.slice(1);
      if (name && !foundParams.has(name)) {
        foundParams.add(name);
      }
      return;
    }

    // for OData-style parameters (parameters inside parentheses)
    // Check if segment matches valid OData syntax:
    // 1. EntitySet('key') or EntitySet(key)
    // 2. EntitySet(Key1=value1,Key2=value2)
    // 3. Function(param=value)
    if (!/^[A-Za-z0-9_.-]+\([^)]*\)$/.test(segment)) {
      return;
    }

    const paramRegex = /[:]([a-zA-Z_]\w*)/g;
    let match;
    while ((match = paramRegex.exec(segment))) {
      if (!match[1]) continue;

      let name = match[1].replace(/[')"`]+$/, '');
      name = name.replace(/^[('"`]+/, '');
      if (name && !foundParams.has(name)) {
        foundParams.add(name);
      }
    }
  });
  return Array.from(foundParams).map((name) => ({ name, value: '' }));
};

export const splitOnFirst = (str, char) => {
  if (!str || !str.length) {
    return [str];
  }

  // Mask {{ }} template variables so their contents don't interfere with the search
  const masked = str.replace(/\{\{.*?\}\}/g, (match) => '_'.repeat(match.length));
  const index = masked.indexOf(char);

  if (index === -1) {
    return [str];
  }

  return [str.slice(0, index), str.slice(index + 1)];
};

export const isValidUrl = (url) => {
  try {
    new URL(url);
    return true;
  } catch (err) {
    return false;
  }
};

/**
 * `localhost:6000/x` becomes `http://localhost:6000/x`. A schemeless URL is sent over plain
 * HTTP, but `new URL()` and HAR generation both reject it, so callers that have to parse one
 * supply the scheme first. An empty URL is left alone for the caller to report, and so is a
 * leading `{{var}}` — the variable may carry the scheme itself.
 */
export const prependDefaultScheme = (url) => {
  if (!url || hasExplicitScheme(url) || url.startsWith('{{')) {
    return url;
  }

  return `${DEFAULT_SCHEME}${url}`;
};

export const isHttpUrl = (url) => {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
};

// Allowlist rather than denylist: accept http(s) URLs and scheme-less
// references (e.g. a docs-relative path like ./assets/logo.png), reject
// anything else with an explicit protocol (javascript:, data:, file:, ...).
export const isSafeUrl = (url) => {
  if (typeof url !== 'string' || !url.length) {
    return false;
  }

  if (isHttpUrl(url)) {
    return true;
  }

  return !/^[a-z][a-z0-9+.-]*:/i.test(url);
};

const MAX_PORT = 65535;

// Unix socket (unix:/path, unix-abstract:name) and Windows named pipe (\\.\pipe\name,
// //./pipe/name) endpoints address no port, so there is none to check.
const GRPC_LOCAL_TRANSPORT_REGEX = /^(unix:|unix-abstract:|\\\\\.\\pipe\\|\/\/\.\/pipe\/)/i;

// The port an authority was typed with, or '' when it carries none.
const getAuthorityPort = (url) => {
  const authority = url.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '').split(/[/?#]/)[0];
  const hostPort = authority.slice(authority.lastIndexOf('@') + 1);

  // IPv6 literals ([::1]:50051) hold colons of their own, so the port follows the bracket
  if (hostPort.startsWith('[')) {
    const afterLiteral = hostPort.slice(hostPort.indexOf(']') + 1);
    return afterLiteral.startsWith(':') ? afterLiteral.slice(1) : '';
  }

  const [, port = ''] = hostPort.split(':');
  return port;
};

/**
 * Why a gRPC endpoint cannot be reached, or null when it can be. The gRPC client parses the
 * endpoint with `new URL()`, which rejects a port outside 1-65535 — caught here instead, the
 * request never leaves the app. An endpoint still holding a `{{variable}}` is left alone: it
 * is the resolved value that gets dialled.
 */
export const getGrpcUrlValidationError = (url) => {
  if (typeof url !== 'string') {
    return null;
  }

  const endpoint = url.trim();
  if (!endpoint || endpoint.includes('{{') || GRPC_LOCAL_TRANSPORT_REGEX.test(endpoint)) {
    return null;
  }

  const port = getAuthorityPort(endpoint);
  if (port !== '' && !(/^\d+$/.test(port) && Number(port) >= 1 && Number(port) <= MAX_PORT)) {
    return `Invalid gRPC URL: port "${port}" must be a number between 1 and ${MAX_PORT}`;
  }

  // The scheme the client fills a bare endpoint with doesn't change whether it parses
  if (!isValidUrl(endpoint.includes('://') ? endpoint : `grpcs://${endpoint}`)) {
    return 'Invalid gRPC URL';
  }

  return null;
};

export const interpolateUrl = ({ url, variables }) => {
  if (!url || !url.length || typeof url !== 'string') {
    return;
  }

  return interpolate(url, variables);
};

export const interpolateUrlPathParams = (url, params, variables = {}, options = {}) => {
  const substituteValue = (value) => {
    const v = value == null ? '' : String(value);
    return options.encodeUrl ? encodeURIComponent(v) : v;
  };

  const getInterpolatedBasePath = (pathname, params) => {
    let replacedPathname = pathname
      .split('/')
      .map((segment) => {
        // traditional path parameters
        if (segment.startsWith(':')) {
          const name = segment.slice(1);
          const pathParam = params.find((p) => p?.name === name && p?.type === 'path');
          return hasResolvablePathParamValue(pathParam) ? substituteValue(pathParam.value) : segment;
          // return pathParam ? substituteValue(pathParam.value) : segment;
        }

        // for OData-style parameters (parameters inside parentheses)
        // Check if segment matches valid OData syntax:
        // 1. EntitySet('key') or EntitySet(key)
        // 2. EntitySet(Key1=value1,Key2=value2)
        // 3. Function(param=value)
        if (!/^[A-Za-z0-9_.-]+\([^)]*\)$/.test(segment)) {
          return segment;
        }

        const regex = /[:]([a-zA-Z_]\w*)/g;
        let match;
        let result = segment;
        while ((match = regex.exec(segment))) {
          if (!match[1]) continue;

          let name = match[1].replace(/[')"`]+$/, '');
          name = name.replace(/^[('"`]+/, '');
          if (!name) continue;

          const pathParam = params.find((p) => p?.name === name && p?.type === 'path');
          if (hasResolvablePathParamValue(pathParam)) {
            result = result.replace(':' + match[1], substituteValue(pathParam.value));
          }
        }
        return result;
      })
      .join('/');

    return interpolate(replacedPathname, variables);
  };

  if (!url.startsWith('http://') && !url.startsWith('https://')) {
    url = `http://${url}`;
  }

  // When raw is true, resolve :params via pure string manipulation without
  // passing through new URL(), which would percent-encode characters like spaces.
  // This preserves the user's original encoding choices for snippet generation.
  if (options.raw) {
    const enabledPathParams = (params || []).filter((p) => p.enabled !== false && p.type === 'path');
    if (enabledPathParams.length === 0) return url;

    const separatorIdx = url.search(/[?#]/);
    const pathPart = separatorIdx >= 0 ? url.substring(0, separatorIdx) : url;
    const rest = separatorIdx >= 0 ? url.substring(separatorIdx) : '';

    // resolvedPath includes the origin (scheme + host) since pathPart is the full URL before ?/#
    const resolvedPath = getInterpolatedBasePath(pathPart, enabledPathParams);
    return `${resolvedPath}${rest}`;
  }

  let uri;

  try {
    uri = new URL(url);
  } catch (error) {
    // if the URL is invalid, return the URL as is
    return url;
  }

  const basePath = getInterpolatedBasePath(uri.pathname, params);

  return `${uri.origin}${basePath}${uri?.search || ''}`;
};
