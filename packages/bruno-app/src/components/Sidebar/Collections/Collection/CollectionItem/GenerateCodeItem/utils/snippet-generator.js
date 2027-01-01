import { buildHar } from '@usebruno/common';
import { stripOrigin } from '@usebruno/common/utils';
import { getAllVariables, getTreePathFromCollectionToItem, mergeHeaders } from 'utils/collections/index';
import { resolveInheritedAuth } from 'utils/auth';
import { get } from 'lodash';
import { interpolateUrl, interpolateUrlPathParams, prependDefaultScheme } from 'utils/url/index';
import { parse } from 'url';
import { stringify } from 'query-string';

// Folds any `cookie`/`Cookie` header into a single header.
const mergeCookieHeaders = (headers, capitalizeCookieHeaderName) => {
  let cookieHeaderIndex = -1;
  const merged = [];
  for (const header of headers) {
    if (header.name.toLowerCase() !== 'cookie') {
      merged.push(header);
      continue;
    }
    if (cookieHeaderIndex === -1) {
      cookieHeaderIndex = merged.length;
      merged.push({ ...header, name: capitalizeCookieHeaderName ? 'Cookie' : header.name });
    } else {
      merged[cookieHeaderIndex].value += `; ${header.value}`;
    }
  }
  return merged;
};

// curl --digest / --ntlm are surface-level snippet adjustments, not part of
// the HAR contract — keep them at this layer.
const addCurlAuthFlags = (curlCommand, auth) => {
  if (!auth || !curlCommand) return curlCommand;

  const authMode = auth.mode;

  if (authMode === 'digest' || authMode === 'ntlm') {
    const username = get(auth, `${authMode}.username`, '');
    const password = get(auth, `${authMode}.password`, '');
    const credentials = password ? `${username}:${password}` : username;
    const authFlag = authMode === 'digest' ? '--digest' : '--ntlm';
    const escapedCredentials = credentials.replace(/'/g, `'\\''`);

    const curlMatch = curlCommand.match(/^(curl(?:\.exe)?)/i);
    if (curlMatch) {
      const curlCmd = curlMatch[1];
      const restOfCommand = curlCommand.slice(curlCmd.length);
      return `${curlCmd} ${authFlag} --user '${escapedCredentials}'${restOfCommand}`;
    }
  }

  return curlCommand;
};

// httpsnippet wraps python requests multipart file calls in quotes (e.g. "open('a.png', 'rb')").
// Unwrap only entries inside the `files = ...` block that match an actual file param from HAR
// postData, and escape backslashes/single quotes in the resulting Python literal.
const unwrapPythonOpenCalls = (snippet, postData) => {
  if (!snippet || postData?.mimeType !== 'multipart/form-data' || !Array.isArray(postData.params)) {
    return snippet;
  }

  const quoteEscapedFiles = new Map();
  const rawFiles = new Map();
  for (const param of postData.params) {
    if (!param?.fileName) {
      continue;
    }
    const original = param.fileName;
    const quoteEscaped = original.replace(/"/g, '\\"');
    if (!quoteEscapedFiles.has(quoteEscaped)) {
      quoteEscapedFiles.set(quoteEscaped, original);
    }
    if (!rawFiles.has(original)) {
      rawFiles.set(original, original);
    }
  }

  if (quoteEscapedFiles.size === 0) {
    return snippet;
  }

  const toPythonOpenCall = (match, filePath) => {
    const fileName = quoteEscapedFiles.get(filePath) ?? rawFiles.get(filePath);
    if (fileName === undefined) {
      return match;
    }
    const pythonLiteral = fileName.replace(/\\/g, '\\\\').replace(/'/g, '\\\'');
    return `open('${pythonLiteral}', 'rb')`;
  };

  const lines = snippet.split('\n');
  let inFilesBlock = false;
  let bracketDepth = 0;

  return lines.map((line) => {
    if (!inFilesBlock && /^\s*files\s*=\s*[\[{]/.test(line)) {
      inFilesBlock = true;
    }

    if (!inFilesBlock) {
      return line;
    }

    const updated = line.replace(/"open\('(.+?)', 'rb'\)"/gs, toPythonOpenCall);

    // Scan after unwrapping so matched paths are properly escaped single-quoted Python literals
    // before counting `{`/`[` depth (httpsnippet escapes only `"` and leaves `\` unchanged).
    let quote = null;
    for (let i = 0; i < updated.length; i += 1) {
      const ch = updated[i];
      if (quote) {
        if (ch === '\\') {
          i += 1;
        } else if (ch === quote) {
          quote = null;
        }
        continue;
      }
      if (ch === '"' || ch === '\'') {
        quote = ch;
      } else if (ch === '{' || ch === '[') {
        bracketDepth += 1;
      } else if (ch === '}' || ch === ']') {
        bracketDepth -= 1;
      }
    }

    if (bracketDepth <= 0) {
      inFilesBlock = false;
      bracketDepth = 0;
    }

    return updated;
  }).join('\n');
};

const generateSnippet = async ({ language, item, collection, shouldInterpolate = false }) => {
  try {
    // Get HTTPSnippet dynamically so mocks can be applied in tests
    const { HTTPSnippet } = require('httpsnippet');

    const variables = getAllVariables(collection, item);
    const request = item.request;

    let effectiveAuth = request.auth;
    if (request.auth?.mode === 'inherit') {
      const resolvedRequest = resolveInheritedAuth(item, collection);
      effectiveAuth = resolvedRequest.auth;
    }

    const requestTreePath = getTreePathFromCollectionToItem(collection, item);
    const mergedHeaders = mergeHeaders(collection, request, requestTreePath);

    const settings = item.draft ? get(item, 'draft.settings') : get(item, 'settings');

    // buildHar intentionally does NOT resolve `{{var}}` / `:pathParam` in the URL
    const sourceUrl = shouldInterpolate
      ? interpolateUrlPathParams(
          interpolateUrl({ url: request.url, variables }) || '',
          request.params,
          variables,
          { raw: true }
        )
      : prependDefaultScheme(request.url);

    const { har, rawUrl, encodedUrl, unhash } = await buildHar({
      request: {
        method: request.method,
        url: sourceUrl,
        params: request.params,
        pathParams: [],
        headers: mergedHeaders,
        body: request.body,
        auth: effectiveAuth,
        settings
      },
      variables,
      shouldInterpolate,
      oauth2Credentials: collection?.oauth2Credentials,
      collectionUid: collection?.uid
    });

    const isCurl = language.target === 'shell' && language.client === 'curl';
    const isLibcurl = language.target === 'c' && language.client === 'libcurl';

    // Generate snippet using HTTPSnippet
    const snippet = new HTTPSnippet({ ...har, headers: mergeCookieHeaders(har.headers, isCurl || isLibcurl) });
    let result = snippet.convert(language.target, language.client);

    // curl --digest / --ntlm flags. Snippet-text manipulation, not HAR.
    if (isCurl) {
      result = addCurlAuthFlags(result, effectiveAuth);
    }

    if (language.target === 'python' && language.client === 'requests') {
      result = unwrapPythonOpenCalls(result, har.postData);
    }
    /**
     *
     * Display-swap. HTTPSnippet renders the URL in encoded form (using har.queryString as the source of truth).
     * For OFF mode we want the user's raw bytes visible in the snippet — swap the encoded path+query substring for the raw form.
     * buildHar derives `rawUrl` from the exact URL passed in above, so it carries the user's
     * pre-encoded bytes (and, when the toggle is OFF, the un-substituted placeholders).
     * `item.rawUrl` remains honoured for callers that resolve the URL themselves and want
     * their own bytes displayed; GenerateCodeItem no longer sets it.
     */
    const displayRawUrl = item.rawUrl || rawUrl;
    const parsed = parse(encodedUrl, true, true);
    const search = stringify(parsed.query, { sort: false });
    const httpSnippetPath = search ? `${parsed.pathname}?${search}` : parsed.pathname;

    let desiredPath;
    if (settings?.encodeUrl === true) {
      // Apply the same encodeUrl() transform used by the actual request execution path
      // so the snippet matches what's sent on the wire.
      desiredPath = stripOrigin(encodedUrl);
    } else {
      desiredPath = stripOrigin(displayRawUrl);
      // HTTP raw target uses spaces as delimiters in the request line
      // (RFC 7230 §3.1.1), so a literal space would terminate the URI early.
      if (language.target === 'http') {
        desiredPath = desiredPath.replace(/ /g, '%20');
      }
    }

    if (httpSnippetPath !== desiredPath && httpSnippetPath?.length > 1) {
      if (desiredPath.startsWith('?')) {
        // The URL has a query but no path (`http://host?x=1`), so `stripOrigin` leaves a bare `?x=1`.
        // Where the snippet prints the full URL that is what we want (`http://host?x=1`). Where it
        // prints only the request target (`GET /?x=1`, `path: '/?x=1'`), the target must keep its
        // leading `/`, so the raw query is swapped in behind a `/` there, as for any URL with a path.
        result = result.replaceAll(httpSnippetPath, (match, offset, text) => {
          const prev = text[offset - 1];
          const followsAuthority = prev !== undefined && !/[\s"'`(=,]/.test(prev);
          return followsAuthority ? desiredPath : `/${desiredPath}`;
        });
      } else {
        result = result.replaceAll(httpSnippetPath, desiredPath);
      }
    }

    // Restore `{{var}}` placeholders that buildHar hashed during processing.
    return unhash(result);
  } catch (error) {
    console.error('Error generating code snippet:', error);
    return 'Error generating code snippet';
  }
};

export {
  generateSnippet
};
