/**
 * The scheme a schemeless URL is sent over. "localhost:8080/api" and
 * "{{host}}/api" (where the variable carries no scheme of its own) both go out
 * over plain HTTP, so this is what callers prepend when a URL has to be parsed
 * or displayed with an explicit scheme.
 */
const DEFAULT_SCHEME = 'http://';

/**
 * Returns the explicit network scheme of `url` (without "://"), or null when it
 * has none.
 *
 * Per the WHATWG URL Standard, all network-fetch schemes (http, https, ftp,
 * ws, wss, file) require "://" — the authority component is mandatory.
 * This means "localhost:8080" is NOT a scheme: the colon separates host from
 * port, so callers should prepend `DEFAULT_SCHEME` to it.
 *
 * The scheme character set (ASCII alpha/digit/+/-/.) follows the WHATWG URL
 * scheme-state parser, which accepts the same characters as all major browsers.
 * @see https://url.spec.whatwg.org/#scheme-state
 *
 * @example
 * getExplicitScheme('https://example.com') // 'https'
 * getExplicitScheme('ftp://files.example') // 'ftp'
 * getExplicitScheme('localhost:8080')       // null — port colon, not scheme
 * getExplicitScheme('example.com/api')      // null — no scheme at all
 */
function getExplicitScheme(url: string): string | null {
  // All WHATWG network schemes require authority ("://").
  const authorityStart = url.indexOf('://');
  if (authorityStart < 1) return null;

  const scheme = url.slice(0, authorityStart);

  // WHATWG URL scheme-state: first character must be ASCII alpha.
  const first = scheme[0];
  const isAlpha = (c: string) => {
    return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z');
  };

  if (!isAlpha(first)) {
    return null;
  }

  // Remaining characters must be ASCII alphanumeric, "+", "-", or ".".
  const isSchemeChar = (c: string) => {
    return isAlpha(c) || (c >= '0' && c <= '9') || c === '+' || c === '-' || c === '.';
  };
  return scheme.slice(1).split('').every(isSchemeChar) ? scheme : null;
}

/**
 * Returns true when `url` already carries an explicit network scheme.
 *
 * @example
 * hasExplicitScheme('https://example.com') // true
 * hasExplicitScheme('localhost:8080')       // false — port colon, not scheme
 */
function hasExplicitScheme(url: string): boolean {
  return getExplicitScheme(url) !== null;
}

interface QueryParam {
  name: string;
  value?: string;
}

interface BuildQueryStringOptions {
  encode?: boolean;
  escapeDelimiters?: boolean;
}

interface ExtractQueryParamsOptions {
  decode?: boolean;
  /**
   * When `true` (default), anything after `#` is discarded before splitting
   * on `&` — matches the URL-bar reducer's view where `#` is the fragment
   * delimiter. Pass `false` from callers that want `#` to round-trip as data
   * (e.g., `encodeUrl`, which encodes `#` to `%23` rather than treating it
   * as a structural fragment marker).
   */
  stripFragment?: boolean;
}

// Per PR #5507's design contract: when encode is true, run encodeURIComponent on the
// value even if it's already encoded. Pre-encoded inputs intentionally double-encode
// (e.g. `%23` → `%2523`) — useful for redirect URLs where the server expects to
// receive the encoded form after one round of URL-decoding.
function buildQueryString(paramsArray: QueryParam[], { encode = false, escapeDelimiters = false }: BuildQueryStringOptions = {}): string {
  // Displayed query strings keep templates and existing percent escapes intact.
  const escapeDelimiter = (part: string) => part.startsWith('{{') ? part : encodeURIComponent(part);
  return paramsArray
    .filter(({ name }) => typeof name === 'string' && name.trim().length > 0)
    .map(({ name, value }) => {
      const finalName = encode ? encodeURIComponent(name)
        : escapeDelimiters ? name.replace(/\{\{[^}]+\}\}|[&#=]/g, escapeDelimiter) : name;

      if (value === undefined) {
        return finalName;
      }

      const finalValue = encode ? encodeURIComponent(value)
        : escapeDelimiters ? String(value).replace(/\{\{[^}]+\}\}|[&#]/g, escapeDelimiter) : value;
      return `${finalName}=${finalValue}`;
    })
    .join('&');
}

function parseQueryParams(query: string, { decode = false, stripFragment = true }: ExtractQueryParamsOptions = {}): QueryParam[] {
  if (!query || !query.length) {
    return [];
  }

  try {
    const queryString = stripFragment ? query.split('#')[0] : query;
    const pairs = queryString.split('&');

    const params = pairs.map((pair) => {
      const [name, ...valueParts] = pair.split('=');

      if (!name) {
        return null;
      }

      // Distinguish between ?param (no '=' at all) and ?param= (has '=' with empty value)
      const hasEqualsSign = pair.includes('=');
      const value = hasEqualsSign ? (decode ? decodeURIComponent(valueParts.join('=')) : valueParts.join('=')) : undefined;

      return {
        name: decode ? decodeURIComponent(name) : name,
        value
      };
    }).filter((param): param is NonNullable<typeof param> => param !== null);

    return params;
  } catch (error) {
    console.error('Error parsing query params:', error);
    return [];
  }
}

// decodeURIComponent throws on bare '%' or malformed %XX. Forgiving variant that
// decodes well-formed escapes and leaves anything else alone. Exported so other
// modules can use it without each one inventing its own try/catch. Not used
// inside encodeUrl itself (PR #5507's design is content-blind — no decode-encode).
const safeDecodeURIComponent = (s: string): string => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s.replace(/%[0-9A-Fa-f]{2}/g, (m) => {
      try {
        return decodeURIComponent(m);
      } catch {
        return m;
      }
    });
  }
};

// Path-side encoding is idempotent: decode any already-encoded sequence first,
// then re-encode. The reason — `interpolateVars` in the runtime goes through
// `new URL(url).pathname`, which auto-encodes path chars (`"` → `%22`,
// ` ` → `%20`, etc.) before the request reaches `encodeUrl()` at the wire
// boundary. Without `safeDecodeURIComponent` here, the second pass would
// content-blind-encode again (`%22` → `%2522`) and the wire URL would be
// double-encoded. By decoding-then-encoding we collapse both cases (raw input
// + already-encoded input) to the same single-encoded form.
//
// NOTE: this idempotency is path-side only. The QUERY side stays content-blind
// per PR #5507's contract — query values are user data and pre-encoded inputs
// are a legitimate signal that the user wants the encoding to survive a server
// URL-decode pass (the redirect-URL use case). See `encodeUrl` below.
const encodePathSegments = (path: string): string =>
  path
    .split('/')
    .map((segment) => encodeURIComponent(safeDecodeURIComponent(segment)))
    .join('/');

// Encodes path segments and query name/value pairs when the URL Encoding toggle is on.
// Content-blind per PR #5507's design contract: applying it to an already-encoded
// input intentionally double-encodes (e.g. `?q=%20` → `?q=%2520`).
//
// `#` is treated as **data**, not as the RFC 3986 §3.5 fragment delimiter:
//   `?token=abc#def`  →  `?token=abc%23def`   (toggle ON)
// The previous strip-or-preserve behavior caused surprising UX (silent data
// loss in the snippet, or asymmetric ON/OFF behavior). Since Bruno is an
// HTTP API client where fragments are essentially never useful on the wire,
// encoding `#` as data is the predictable choice. To send a URL with a
// literal `#section` fragment, toggle OFF — OFF preserves the user's URL
// byte-for-byte.
const encodeUrl = (url: string): string => {
  if (!url || typeof url !== 'string') {
    return url;
  }

  // Separate origin+path from the query string. `#` is intentionally NOT
  // extracted as a fragment — it flows through as data and ends up encoded
  // as `%23` either in the path (`encodePathSegments`) or the query value
  // (`encodeURIComponent` via the parseQueryParams → rebuild loop below).
  const queryIdx = url.indexOf('?');
  const originAndPath = queryIdx >= 0 ? url.slice(0, queryIdx) : url;
  const queryString = queryIdx >= 0 ? url.slice(queryIdx + 1) : '';

  // Preserve scheme + authority verbatim; only encode the path segments.
  // [^/?#]* matches everything in the authority including userinfo, host, port,
  // and bracketed IPv6 literals. `#` is excluded so a misplaced `#` (e.g.
  // `https://example.com#bad/path`) is treated as part of path and encoded.
  const originMatch = originAndPath.match(/^([a-z][a-z0-9+.-]*:\/\/[^/?#]*)?(.*)$/i);
  const origin = originMatch?.[1] ?? '';
  const path = originMatch?.[2] ?? originAndPath;

  let result = origin + encodePathSegments(path);

  if (queryIdx >= 0) {
    // stripFragment: false so `#` in the query value is treated as a literal
    // byte and gets encoded to `%23` by the encodeURIComponent below.
    const params = parseQueryParams(queryString, { decode: false, stripFragment: false });
    const rebuilt = params
      .map(({ name, value }) => {
        const encodedName = encodeURIComponent(name);
        if (value === undefined) {
          return encodedName;
        }
        const encodedValue = encodeURIComponent(value);
        return `${encodedName}=${encodedValue}`;
      })
      .filter((pair) => pair.length > 0 && !pair.startsWith('='))
      .join('&');
    result += `?${rebuilt}`;
  }

  return result;
};

// The URL bar and the Params table store the same query in two forms. Use the
// table's row boundaries only when its raw serialization still matches the
// URL suffix. Inline query parameters and script-edited URLs stay URL-driven.
function splitRequestQuery(url: string, params: QueryParam[], encode: boolean) {
  const query = buildQueryString(params);
  const queryStart = url.indexOf('?');
  if (!query || queryStart === -1) {
    return { url, fragment: '', params: [] };
  }

  const fragmentStart = encode ? -1 : url.indexOf('#');
  const queryEnd = fragmentStart === -1 ? url.length : fragmentStart;
  // The displayed URL can escape delimiters from the original rows. Recover
  // those rows so send-time encoding applies to their original values.
  const escapedQuery = buildQueryString(params, { escapeDelimiters: true });
  const escapedStart = queryEnd - escapedQuery.length;
  if (escapedQuery !== query && escapedStart > queryStart
    && (escapedStart === queryStart + 1 || url[escapedStart - 1] === '&')
    && url.slice(escapedStart, queryEnd) === escapedQuery) {
    return { url: url.slice(0, escapedStart), fragment: url.slice(queryEnd), params };
  }

  // A # inside a structured row is data even with encoding disabled.
  const start = encode ? url.length - query.length : url.lastIndexOf(query, queryEnd);
  const end = start + query.length;
  const followsSeparator = start > queryStart && (start === queryStart + 1 || url[start - 1] === '&');
  if (!followsSeparator || !url.startsWith(query, start)
    || (end !== url.length && (encode || url[end] !== '#'))
    || (!encode && start > queryEnd)) {
    return { url, fragment: '', params: [] };
  }

  // A URL bar whose text already parses to these same rows holds no structure
  // the text lost, so the URL keeps driving it: interpolating the whole URL is
  // what lets a template there expand into several query fields. Rows win only
  // when they carry a boundary the text cannot express, as an imported value
  // with a literal & does.
  const urlRows = parseQueryParams(url.slice(start, queryEnd), { stripFragment: false });
  const rowsMatchUrlText = urlRows.length === params.length
    && urlRows.every((row, index) => row.name === params[index].name && row.value === params[index].value);
  if (rowsMatchUrlText) {
    return { url, fragment: '', params: [] };
  }

  return { url: url.slice(0, start), fragment: url.slice(end), params };
}

function serializeRequestUrl(url: string, params: QueryParam[], fragment: string, encode: boolean): string {
  const absoluteUrl = hasExplicitScheme(url) ? url : DEFAULT_SCHEME + url;
  const base = encode ? encodeUrl(absoluteUrl) : absoluteUrl;
  if (!params.length) {
    return base;
  }

  // OFF preserves existing escapes and literal percent signs. Only escape
  // delimiters that would otherwise change the structure of the query.
  const query = encode
    ? buildQueryString(params, { encode: true })
    : buildQueryString(params.map(({ name, value }) => ({
        name: name.replace(/[&#=]/g, encodeURIComponent),
        value: value === undefined ? undefined : String(value).replace(/[&#]/g, encodeURIComponent)
      })));
  const separator = !base.includes('?') ? '?' : (/[?&]$/.test(base) ? '' : '&');
  return base + separator + query + fragment;
}

/**
 * Strip the origin (scheme + authority) from a URL, returning the path, query, and fragment.
 * Returns '/' if the URL has no path component.
 *
 * @example
 * stripOrigin('https://example.com/api/users?name=foo') // '/api/users?name=foo'
 * stripOrigin('http://localhost:3000')                   // '/'
 * stripOrigin('ftp://files.example.com/pub')             // '/pub'
 */
const stripOrigin = (url: string): string => {
  return url.replace(/^[A-Za-z][A-Za-z0-9+.-]*:\/\/[^/?#]*/, '') || '/';
};

/**
 * Normalize a Bruno request URL to a mock-server route path.
 * Strips scheme/host, leading `{{var}}`, query strings; turns remaining `{{var}}` into `:var`
 * so it matches Express-style route params. Callers that persist or display the user-typed URL
 * pass `preserveTemplateVars: true` to keep `{{var}}` intact.
 */
const extractMockRoutePath = (rawUrl: unknown, { preserveTemplateVars = false } = {}): string => {
  if (!rawUrl) {
    return '/';
  }

  let cleaned = String(rawUrl).trim();
  cleaned = cleaned.replace(/^\{\{[^}]+\}\}/, '');

  if (cleaned.startsWith('http://') || cleaned.startsWith('https://')) {
    try {
      cleaned = new URL(cleaned).pathname;
    } catch {
      const withoutScheme = cleaned.replace(/^https?:\/\//, '');
      const slashIndex = withoutScheme.indexOf('/');
      cleaned = slashIndex === -1 ? '/' : withoutScheme.slice(slashIndex);
      const qIndex = cleaned.indexOf('?');
      if (qIndex !== -1) {
        cleaned = cleaned.substring(0, qIndex);
      }
    }
  } else {
    const ipHostMatch = cleaned.match(/^(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?(\/[^?#]*)?/);
    if (ipHostMatch) {
      cleaned = ipHostMatch[1] || '/';
    } else {
      const domainHostMatch = cleaned.match(/^(?:[a-zA-Z0-9-]+\.)+[a-zA-Z0-9-]+(?::\d+)?(\/[^?#]*)?/);
      if (domainHostMatch) {
        cleaned = domainHostMatch[1] || '/';
      } else {
        const bareHostMatch = cleaned.match(/^[a-zA-Z0-9-]+:\d+(\/[^?#]*)?/);
        if (bareHostMatch) {
          cleaned = bareHostMatch[1] || '/';
        }
      }
    }

    const qIndex = cleaned.indexOf('?');
    if (qIndex !== -1) {
      cleaned = cleaned.substring(0, qIndex);
    }
  }

  if (preserveTemplateVars) {
    cleaned = cleaned.replace(/%7B%7B([^%]+)%7D%7D/gi, '{{$1}}');
  } else {
    cleaned = cleaned.replace(/\{\{([^}]+)\}\}/g, ':$1');
  }

  if (!cleaned.startsWith('/')) {
    cleaned = `/${cleaned}`;
  }
  if (cleaned.length > 1 && cleaned.endsWith('/')) {
    cleaned = cleaned.slice(0, -1);
  }
  cleaned = cleaned.replace(/\/+/g, '/');

  return cleaned || '/';
};

interface MockResponseRouteKeyInput {
  request?: {
    method?: string;
    url?: string;
  } | null;
  response?: {
    status?: number | string;
  } | null;
}

const getMockResponseRouteKey = (response?: MockResponseRouteKeyInput | null): string => {
  const method = (response?.request?.method || 'GET').toUpperCase();
  const url = extractMockRoutePath(response?.request?.url);
  const status = Number(response?.response?.status) || 200;
  return `${method} ${url}::${status}`;
};

const isSameOrigin = (url1: string, url2: string): boolean => {
  try {
    const parsed1 = new URL(url1);
    const parsed2 = new URL(url2);
    return parsed1.origin === parsed2.origin;
  } catch (err) {
    return false;
  }
};

export {
  DEFAULT_SCHEME,
  getExplicitScheme,
  hasExplicitScheme,
  encodeUrl,
  splitRequestQuery,
  serializeRequestUrl,
  parseQueryParams,
  buildQueryString,
  stripOrigin,
  safeDecodeURIComponent,
  extractMockRoutePath,
  getMockResponseRouteKey,
  isSameOrigin,
  type QueryParam,
  type BuildQueryStringOptions,
  type ExtractQueryParamsOptions,
  type MockResponseRouteKeyInput
};
