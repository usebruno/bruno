import { buildHar, interpolate } from '@usebruno/common';
import { stripOrigin } from '@usebruno/common/utils';
import { getAllVariables, getTreePathFromCollectionToItem, mergeHeaders } from 'utils/collections/index';
import { resolveInheritedAuth } from 'utils/auth';
import { get } from 'lodash';
import { interpolateUrl, interpolateUrlPathParams, prependDefaultScheme } from 'utils/url/index';
import { parse } from 'url';
import { stringify } from 'query-string';
import { quote } from 'shell-quote';

const isAbsoluteFilePath = (filePath) => (
  filePath.startsWith('/')
  || filePath.startsWith('\\\\')
  || /^[A-Za-z]:[\\/]/.test(filePath)
);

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

const generateSnippet = async ({ language, item, collection, shouldInterpolate = false }) => {
  try {
    // Get HTTPSnippet dynamically so mocks can be applied in tests
    const { HTTPSnippet } = require('httpsnippet');

    const variables = getAllVariables(collection, item);
    const request = item.request;
    const body = request.body;
    const isShellFileRequest = language.target === 'shell' && ['curl', 'httpie', 'wget'].includes(language.client)
      && body?.mode === 'file';
    const hasSelectedFile = Array.isArray(body?.file) && body.file.some((file) => file.selected);
    const harBody = isShellFileRequest && Array.isArray(body.file)
      ? {
          ...body,
          file: body.file.map((file) => {
            if (!file.selected || !file.filePath) return file;

            const filePath = shouldInterpolate ? interpolate(file.filePath, variables) : file.filePath;
            return { ...file, filePath };
          })
        }
      : body;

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
        body: isShellFileRequest && !hasSelectedFile ? undefined : harBody,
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

    let headers = mergeCookieHeaders(har.headers, isCurl || isLibcurl);
    const isShellFileBody = isShellFileRequest && Boolean(har.postData?.text);
    const isCurlFileBody = isCurl && isShellFileBody;
    let postData = har.postData;
    if (isShellFileBody) {
      const contentType = postData.mimeType;
      const contentTypeHeader = headers.find((header) => header.name.toLowerCase() === 'content-type');
      headers = headers.filter((header) => header.name.toLowerCase() !== 'content-type');
      headers.push({ name: contentTypeHeader?.name || 'Content-Type', value: contentType });

      // Keep HTTPSnippet in raw data mode. HTTPie and wget receive the file argument after conversion.
      postData = { mimeType: 'application/octet-stream', text: isCurlFileBody ? `@${postData.text}` : '' };
    }

    // Generate snippet using HTTPSnippet
    const snippet = new HTTPSnippet({ ...har, method: isShellFileRequest ? har.method.toUpperCase() : har.method, headers, postData });
    let result = isCurlFileBody
      ? snippet.convert(language.target, language.client, { binary: true })
      : snippet.convert(language.target, language.client);

    // curl --digest / --ntlm flags. Snippet-text manipulation, not HAR.
    if (isCurl) {
      result = addCurlAuthFlags(result, effectiveAuth);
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
      // A file path can contain the same text as the encoded URL path.
      // Restrict the display swap to the URL argument for file uploads.
      const urlLine = isCurlFileBody ? result.match(/^  --url .*$/m)?.[0] : undefined;
      let snippetText = urlLine || result;
      if (desiredPath.startsWith('?')) {
        // The URL has a query but no path (`http://host?x=1`), so `stripOrigin` leaves a bare `?x=1`.
        // Where the snippet prints the full URL that is what we want (`http://host?x=1`). Where it
        // prints only the request target (`GET /?x=1`, `path: '/?x=1'`), the target must keep its
        // leading `/`, so the raw query is swapped in behind a `/` there, as for any URL with a path.
        snippetText = snippetText.replaceAll(httpSnippetPath, (match, offset, text) => {
          const prev = text[offset - 1];
          const followsAuthority = prev !== undefined && !/[\s"'`(=,]/.test(prev);
          return followsAuthority ? desiredPath : `/${desiredPath}`;
        });
      } else {
        snippetText = snippetText.replaceAll(httpSnippetPath, desiredPath);
      }
      result = urlLine ? result.replace(urlLine, () => snippetText) : snippetText;
    }

    if (isShellFileBody && !isCurlFileBody) {
      const filePath = quote([har.postData.text]);
      if (language.client === 'httpie') {
        result += ` \\\n  < ${filePath}`;
      } else {
        result = result.replace(/^wget /, () => `wget --body-file ${filePath} \\\n  `);
      }
    }

    // Relative file selections are stored relative to the collection. Keep that
    // path portable and make the required working directory explicit in the snippet.
    const hasRelativeSelectedFile = isShellFileRequest && body.file?.some((file) => (
      file.selected && file.filePath && !isAbsoluteFilePath(shouldInterpolate ? interpolate(file.filePath, variables) : file.filePath)
    ));
    const finalResult = unhash(result);
    return hasRelativeSelectedFile
      ? `# Run this command from the collection directory.\n${finalResult}`
      : finalResult;
  } catch (error) {
    console.error('Error generating code snippet:', error);
    return 'Error generating code snippet';
  }
};

export {
  generateSnippet
};
