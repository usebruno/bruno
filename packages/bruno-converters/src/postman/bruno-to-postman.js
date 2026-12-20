import map from 'lodash/map';
import { deleteSecretsInEnvs, deleteUidsInEnvs, deleteUidsInItems, isItemARequest } from '../common';
import translateBruToPostman from '../utils/bruno-to-postman-translator';
import { toDisplayString as ensureString } from '@usebruno/common/utils';

const isItemAFolder = (item) => item.type === 'folder';

const sortItemsBySequence = (items) => [...items].sort((a, b) => a.seq - b.seq);

const sortByNameThenSequence = (items) => {
  const isSeqValid = (seq) => Number.isFinite(seq) && Number.isInteger(seq) && seq > 0;

  const alphabeticallySorted = [...items].sort((a, b) => a.name && b.name && a.name.localeCompare(b.name));

  const withoutSeq = alphabeticallySorted.filter((f) => !isSeqValid(f['seq']));
  const withSeq = alphabeticallySorted.filter((f) => isSeqValid(f['seq'])).sort((a, b) => a.seq - b.seq);

  const sortedItems = withoutSeq;

  withSeq.forEach((item) => {
    const position = item.seq - 1;
    const existingItem = withoutSeq[position];

    const hasItemWithSameSeq = Array.isArray(existingItem)
      ? existingItem?.[0]?.seq === item.seq
      : existingItem?.seq === item.seq;

    if (hasItemWithSameSeq) {
      const newGroup = Array.isArray(existingItem) ? [...existingItem, item] : [existingItem, item];
      withoutSeq.splice(position, 1, newGroup);
    } else {
      withoutSeq.splice(position, 0, item);
    }
  });

  return sortedItems.flat();
};

const sortItemsForExport = (items) => {
  if (!items || !Array.isArray(items)) return [];

  const folders = items.filter((item) => item && isItemAFolder(item));
  const requests = items.filter((item) => item && isItemARequest(item));

  const sortedFolders = sortByNameThenSequence(folders);
  const sortedRequests = sortItemsBySequence(requests);

  return [...sortedFolders, ...sortedRequests];
};

/**
 * Transforms a given URL string into an object representing the protocol, host, path, query, and variables.
 *
 * @param {string} url - The raw URL to be transformed.
 * @param {Object} params - The params object.
 * @returns {Object|null} An object containing the URL's protocol, host, path, query, and variables, or {} if an error occurs.
 */
export const transformUrl = (url, params) => {
  if (typeof url !== 'string' || !url.trim()) {
    url = '';
    console.error('Invalid URL input:', url);
  }

  const urlRegexPatterns = {
    protocolAndRestSeparator: /:\/\//,
    hostAndPathSeparator: /\/(.+)/,
    domainSegmentSeparator: /\./,
    pathSegmentSeparator: /\//,
    queryStringSeparator: /\?/
  };

  const postmanUrl = { raw: url };

  /**
   * Splits a URL into its protocol, host and path.
   *
   * @param {string} url - The URL to be split.
   * @returns {Object} An object containing the protocol and the raw host/path string.
   */
  const splitUrl = (url) => {
    const urlParts = url.split(urlRegexPatterns.protocolAndRestSeparator);
    if (urlParts.length === 1) {
      return { protocol: '', rawHostAndPath: urlParts[0] };
    } else if (urlParts.length === 2) {
      const [hostAndPath, _] = urlParts[1].split(urlRegexPatterns.queryStringSeparator);
      return { protocol: urlParts[0], rawHostAndPath: hostAndPath };
    } else {
      throw new Error(`Invalid URL format: ${url}`);
    }
  };

  /**
   * Splits the host and path from a raw host/path string.
   *
   * @param {string} rawHostAndPath - The raw host and path string to be split.
   * @returns {Object} An object containing the host and path.
   */
  const splitHostAndPath = (rawHostAndPath) => {
    const [host, path = ''] = rawHostAndPath.split(urlRegexPatterns.hostAndPathSeparator);
    return { host, path };
  };

  try {
    const { protocol, rawHostAndPath } = splitUrl(url);
    postmanUrl.protocol = protocol;

    const { host, path } = splitHostAndPath(rawHostAndPath);
    postmanUrl.host = host ? host.split(urlRegexPatterns.domainSegmentSeparator) : [];
    postmanUrl.path = path ? path.split(urlRegexPatterns.pathSegmentSeparator) : [];
  } catch (error) {
    console.error(error.message);
    return {};
  }

  // Construct query params.
  postmanUrl.query = params
    .filter((param) => param.type === 'query')
    .map(({ name, value, description }) => ({ key: name, value, description }));

  // Construct path params.
  postmanUrl.variable = params
    .filter((param) => param.type === 'path')
    .map(({ name, value, description }) => ({ key: name, value, description }));

  return postmanUrl;
};

/**
 * Collapses multiple consecutive slashes (`//`) into a single slash, while skipping the protocol (e.g., `http://` or `https://`).
 *
 * @param {String} url - A URL string
 * @returns {String} The sanitized URL
 *
 */
const collapseDuplicateSlashes = (url) => {
  return url.replace(/(?<!:)\/{2,}/g, '/');
};

/**
 * Replaces all `\\` (backslashes) with `//` (forward slashes) and collapses multiple slashes into one.
 *
 * @param {string} url - The URL to sanitize.
 * @returns {string} The sanitized URL.
 *
 */
export const sanitizeUrl = (url) => {
  let sanitizedUrl = collapseDuplicateSlashes(url.replace(/\\/g, '//'));
  return sanitizedUrl;
};

export const brunoToPostman = (collection, { preserveScripts = false } = {}) => {
  delete collection.uid;
  delete collection.processEnvVariables;
  deleteUidsInItems(collection.items);
  deleteUidsInEnvs(collection.environments);
  deleteSecretsInEnvs(collection.environments);

  const generateInfoSection = () => {
    return {
      name: collection.name,
      description: collection.root?.docs,
      schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json'
    };
  };

  const generateCollectionVars = (collection) => {
    const pattern = /{{[^{}]+}}/g;
    let collectionVars = [];

    const findOccurrences = (obj, results) => {
      if (typeof obj === 'object') {
        if (Array.isArray(obj)) {
          obj.forEach((item) => findOccurrences(item, results));
        } else {
          for (const key in obj) {
            findOccurrences(obj[key], results);
          }
        }
      } else if (typeof obj === 'string') {
        obj.replace(pattern, (match) => {
          const varKey = match.replace(/{{|}}/g, '');
          results.push({
            key: varKey,
            value: '',
            type: 'default'
          });
        });
      }
    };

    findOccurrences(collection, collectionVars);

    // Add request and response vars
    const reqVars = (collection.root?.request?.vars?.req || []).map((v) => ({
      key: v.name,
      value: v.value,
      type: 'default',
      ...(v.description ? { description: v.description } : {}),
      ...(v.enabled === false ? { disabled: true } : {})
    }));

    const resVars = (collection.root?.request?.vars?.res || []).map((v) => ({
      key: v.name,
      value: v.value,
      type: 'default',
      ...(v.description ? { description: v.description } : {}),
      ...(v.enabled === false ? { disabled: true } : {})
    }));

    // Merge and deduplicate final result
    const allVars = [...reqVars, ...resVars, ...collectionVars];
    const finalVarsMap = new Map();
    allVars.forEach((v) => {
      if (!finalVarsMap.has(v.key)) {
        finalVarsMap.set(v.key, v);
      }
    });

    return Array.from(finalVarsMap.values());
  };
  const translateScriptSafely = (script = '') => {
    // When preserving scripts option is enabled, return the
    // script as-is without any bru.* -> pm.* translation
    if (preserveScripts) {
      return script;
    }
    try {
      return translateBruToPostman(script);
    } catch (err) {
      console.warn('Bru→Postman script translation failed, leaving script as-is', err);
      return script;
    }
  };

  const generateEventSection = (item) => {
    const eventArray = [];
    // Request: item.script, Folder: item.root.request.script, Collection: item.request.script
    // Tests: item.tests, Folder: item.root.request.tests, Collection: item.request.tests
    const scriptBlock = item?.script || item?.root?.request?.script || item?.request?.script || {};
    const testsBlock = item?.tests || item?.root?.request?.tests || item?.request?.tests;

    if (scriptBlock.req && typeof scriptBlock.req === 'string') {
      const translated = translateScriptSafely(scriptBlock.req);
      eventArray.push({
        listen: 'prerequest',
        script: {
          type: 'text/javascript',
          packages: {},
          requests: {},
          exec: translated.split('\n')
        }
      });
    }
    // testsBlock is added in the post response script since postman only supports tests in the post response script
    if (scriptBlock.res || testsBlock) {
      const exec = [];
      if (scriptBlock.res && typeof scriptBlock.res === 'string') {
        const translated = translateScriptSafely(scriptBlock.res);
        exec.push(...translated.split('\n'));
      }
      if (testsBlock && typeof testsBlock === 'string') {
        const translatedTests = translateScriptSafely(testsBlock);
        if (exec.length > 0) {
          exec.push('');
        }
        exec.push('// Tests');
        exec.push(...translatedTests.split('\n'));
      }

      // Only push the event if exec has content
      if (exec.length > 0) {
        eventArray.push({
          listen: 'test',
          script: {
            type: 'text/javascript',
            packages: {},
            requests: {},
            exec: exec
          }
        });
      }
    }
    return eventArray;
  };

  const generateHeaders = (headersArray) => {
    if (!headersArray || !Array.isArray(headersArray)) {
      return [];
    }
    return map(headersArray, (item) => {
      return {
        key: item.name || '',
        value: item.value || '',
        description: item.description || '',
        disabled: !item.enabled,
        type: 'default'
      };
    });
  };

  const generateBody = (body, headers) => {
    if (!body || !body.mode) {
      return {
        mode: 'raw',
        raw: ''
      };
    }

    switch (body.mode) {
      case 'file': {
        const selectedFile = Array.isArray(body.file) && body.file.find((file) => file?.selected);
        const hasContentType = headers.some((header) => !header.disabled && header.key.toLowerCase() === 'content-type');
        if (selectedFile?.contentType && !hasContentType) {
          headers.push({ key: 'Content-Type', value: selectedFile.contentType, type: 'default', disabled: false });
        }
        return {
          mode: 'file',
          file: { src: selectedFile?.filePath || null }
        };
      }
      case 'formUrlEncoded':
        return {
          mode: 'urlencoded',
          urlencoded: map(body.formUrlEncoded || [], (bodyItem) => {
            return {
              key: bodyItem.name || '',
              value: bodyItem.value || '',
              disabled: !bodyItem.enabled,
              type: 'default',
              description: bodyItem.description || ''
            };
          })
        };
      case 'multipartForm':
        return {
          mode: 'formdata',
          formdata: map(body.multipartForm || [], (bodyItem) => {
            const isFile = bodyItem.type === 'file';

            const getSrc = () => {
              if (!bodyItem.value) return null;
              if (Array.isArray(bodyItem.value)) {
                if (bodyItem.value.length === 0) return null;
                if (bodyItem.value.length === 1) return bodyItem.value[0];
                return bodyItem.value;
              }
              return bodyItem.value;
            };
            return {
              key: bodyItem.name || '',
              disabled: !bodyItem.enabled,
              type: isFile ? 'file' : 'text',
              description: bodyItem.description || '',
              ...(isFile ? { src: getSrc() } : { value: bodyItem.value || '' }),
              ...(bodyItem.contentType && { contentType: bodyItem.contentType })
            };
          })
        };
      case 'json':
        return {
          mode: 'raw',
          raw: body.json || '',
          options: {
            raw: {
              language: 'json'
            }
          }
        };
      case 'xml':
        return {
          mode: 'raw',
          raw: body.xml || '',
          options: {
            raw: {
              language: 'xml'
            }
          }
        };
      case 'text':
        return {
          mode: 'raw',
          raw: body.text || '',
          options: {
            raw: {
              language: 'text'
            }
          }
        };
      case 'graphql':
        return {
          mode: 'graphql',
          graphql: body.graphql || {}
        };
      default:
        return {
          mode: 'raw',
          raw: ''
        };
    }
  };

  const generateAuth = (itemAuth, isCollection) => {
    switch (itemAuth?.mode) {
      case 'inherit': return undefined;
      case 'bearer':
        return {
          type: 'bearer',
          bearer: [
            {
              key: 'token',
              value: ensureString(itemAuth.bearer?.token),
              type: 'string'
            }
          ]
        };
      case 'basic': {
        return {
          type: 'basic',
          basic: [
            {
              key: 'password',
              value: ensureString(itemAuth.basic?.password),
              type: 'string'
            },
            {
              key: 'username',
              value: ensureString(itemAuth.basic?.username),
              type: 'string'
            }
          ]
        };
      }
      case 'apikey': {
        return {
          type: 'apikey',
          apikey: [
            {
              key: 'key',
              value: ensureString(itemAuth.apikey?.key),
              type: 'string'
            },
            {
              key: 'value',
              value: ensureString(itemAuth.apikey?.value),
              type: 'string'
            },
            {
              key: 'in',
              value: itemAuth.apikey?.placement === 'queryparams' ? 'query' : 'header',
              type: 'string'
            }
          ]
        };
      }
      case 'akamai-edgegrid': {
        return {
          type: 'edgegrid',
          edgegrid: [
            { key: 'accessToken', value: ensureString(itemAuth.akamaiEdgegrid?.accessToken), type: 'string' },
            { key: 'clientToken', value: ensureString(itemAuth.akamaiEdgegrid?.clientToken), type: 'string' },
            { key: 'clientSecret', value: ensureString(itemAuth.akamaiEdgegrid?.clientSecret), type: 'string' },
            { key: 'baseURL', value: ensureString(itemAuth.akamaiEdgegrid?.baseURL), type: 'string' },
            { key: 'nonce', value: ensureString(itemAuth.akamaiEdgegrid?.nonce), type: 'string' },
            { key: 'timestamp', value: ensureString(itemAuth.akamaiEdgegrid?.timestamp), type: 'string' },
            { key: 'headersToSign', value: ensureString(itemAuth.akamaiEdgegrid?.headersToSign), type: 'string' },
            { key: 'maxBodySize', value: itemAuth.akamaiEdgegrid?.maxBodySize ?? '', type: 'string' }
          ]
        };
      }
      case 'awsv4': {
        return {
          type: 'awsv4',
          awsv4: [
            {
              key: 'sessionToken',
              value: ensureString(itemAuth.awsv4?.sessionToken),
              type: 'string'
            },
            {
              key: 'service',
              value: ensureString(itemAuth.awsv4?.service),
              type: 'string'
            },
            {
              key: 'region',
              value: ensureString(itemAuth.awsv4?.region),
              type: 'string'
            },
            {
              key: 'secretKey',
              value: ensureString(itemAuth.awsv4?.secretAccessKey),
              type: 'string'
            },
            {
              key: 'accessKey',
              value: ensureString(itemAuth.awsv4?.accessKeyId),
              type: 'string'
            }
          ]
        };
      }
      case 'digest': {
        // Note on Bruno <-> Postman differences:
        // 1. Bruno and Postman share the same `username`/`password` fields, so they map directly.
        // 2. Postman-only keys (`algorithm`, `nonce`, `nonceCount`, `realm`, `qop`, `cnonce`, `opaque`)
        //    have no Bruno equivalent, so they are omitted here.
        return {
          type: 'digest',
          digest: [
            {
              key: 'password',
              value: ensureString(itemAuth.digest?.password),
              type: 'string'
            },
            {
              key: 'username',
              value: ensureString(itemAuth.digest?.username),
              type: 'string'
            }
          ]
        };
      }
      case 'ntlm': {
        // Note on Bruno <-> Postman differences:
        // 1. Bruno and Postman share the same `username`/`password`/`domain` fields, so they map directly.
        // 2. Postman-only keys (`workstation`) have no Bruno equivalent, so they are omitted here.
        return {
          type: 'ntlm',
          ntlm: [
            {
              key: 'username',
              value: ensureString(itemAuth.ntlm?.username),
              type: 'string'
            },
            {
              key: 'password',
              value: ensureString(itemAuth.ntlm?.password),
              type: 'string'
            },
            {
              key: 'domain',
              value: ensureString(itemAuth.ntlm?.domain),
              type: 'string'
            }
          ]
        };
      }
      case 'oauth1': {
        // Note on Bruno <-> Postman differences:
        // 1. Bruno's `placement` supports 'header'/'query'/'body', but Postman only has the boolean
        //    `addParamsToHeader`. We map 'query' -> false and everything else (including 'body') -> true.
        // 2. Postman-only keys (`addEmptyParamsToSign`, `disableHeaderEncoding`) have no Bruno equivalent,
        //    so they are omitted here.
        // 3. `privateKey` is only relevant for RSA signature methods, so it is exported only when the
        //    signature method is an RSA type (`RSA-SHA1`/`RSA-SHA256`/`RSA-SHA512`).
        //    When Bruno's `privateKeyType` is 'file', `privateKey` holds a relative file path (not the PEM
        //    content). Postman expects the inline PEM string and has no file concept, and export runs in the
        //    browser with no filesystem access, so the file cannot be resolved here. We export an empty
        //    `privateKey` in file mode to avoid leaking a path that Postman couldn't use anyway.
        //    Text-mode keys export correctly.
        const oauth1 = itemAuth.oauth1 || {};
        const signatureMethod = ensureString(oauth1.signatureMethod, 'HMAC-SHA1');
        const isRsa = signatureMethod.startsWith('RSA-');
        const privateKey = oauth1.privateKeyType === 'file' ? '' : ensureString(oauth1.privateKey);
        return {
          type: 'oauth1',
          oauth1: [
            {
              key: 'consumerKey',
              value: ensureString(oauth1.consumerKey),
              type: 'string'
            },
            {
              key: 'consumerSecret',
              value: ensureString(oauth1.consumerSecret),
              type: 'string'
            },
            {
              key: 'token',
              value: ensureString(oauth1.accessToken),
              type: 'string'
            },
            {
              key: 'tokenSecret',
              value: ensureString(oauth1.accessTokenSecret),
              type: 'string'
            },
            {
              key: 'signatureMethod',
              value: signatureMethod,
              type: 'string'
            },
            ...(isRsa ? [{
              key: 'privateKey',
              value: privateKey,
              type: 'string'
            }] : []),
            {
              key: 'callback',
              value: ensureString(oauth1.callbackUrl),
              type: 'string'
            },
            {
              key: 'verifier',
              value: ensureString(oauth1.verifier),
              type: 'string'
            },
            {
              key: 'timestamp',
              value: ensureString(oauth1.timestamp),
              type: 'string'
            },
            {
              key: 'nonce',
              value: ensureString(oauth1.nonce),
              type: 'string'
            },
            {
              key: 'version',
              value: ensureString(oauth1.version, '1.0'),
              type: 'string'
            },
            {
              key: 'realm',
              value: ensureString(oauth1.realm),
              type: 'string'
            },
            {
              key: 'addParamsToHeader',
              value: oauth1.placement === 'query' ? false : true,
              type: 'boolean'
            },
            {
              key: 'includeBodyHash',
              value: oauth1.includeBodyHash || false,
              type: 'boolean'
            }
          ]
        };
      }
      case 'oauth2': {
        // Note on Bruno <-> Postman differences:
        // 1. Bruno's `grantType` maps to Postman's `grant_type`. Bruno's `authorization_code` with
        //    `pkce: true` becomes Postman's `authorization_code_with_pkce`; `password` becomes
        //    `password_credentials`; the rest keep the same value.
        // 2. Bruno-only fields (`autoRefreshToken`(not exposed by postman as part of export), `autoFetchToken`, `tokenSource`) have no Postman equivalent, so they are omitted here.
        // 3. Bruno's `tokenPlacement` ('header'/'url') maps to Postman's `addTokenTo`, where the query case
        //    is represented as 'queryParams' (not 'url').
        // 4. Postman-only keys (`useBrowser`, `code_verifier`) have no Bruno equivalent, so
        //    they are not produced here. Postman lets you enable `useBrowser` ("Authorize using
        //    browser") per collection/folder/request. In Bruno, using the system browser is a
        //    global preference (`request.oauth2.useSystemBrowser`) applied to all OAuth2 requests
        //    and cannot be scoped per collection/folder/request.
        // 5. Bruno's `additionalParameters` (authorization/token/refresh) map to Postman's
        //    `authRequestParams`/`tokenRequestParams`/`refreshRequestParams`, with `sendIn`
        //    ('headers'/'queryparams'/'body') mapped to `send_as` ('request_header'/'request_url'/'request_body').
        const oauth2 = itemAuth.oauth2 || {};

        // Maps a Bruno additional-parameters array to Postman's request-params format
        const sendInToSendAs = { headers: 'request_header', queryparams: 'request_url', body: 'request_body' };
        const mapAdditionalParams = (params) => (params || []).map((param) => ({
          key: ensureString(param.name),
          value: ensureString(param.value),
          enabled: param.enabled !== false,
          send_as: sendInToSendAs[param.sendIn] || 'request_header'
        }));

        const grantTypeMap = {
          authorization_code: oauth2.pkce ? 'authorization_code_with_pkce' : 'authorization_code',
          password: 'password_credentials',
          client_credentials: 'client_credentials',
          implicit: 'implicit'
        };
        const grantType = grantTypeMap[oauth2.grantType] || 'client_credentials';
        // Empty/null values are filtered out below, so keys can be listed unconditionally.
        const oauth2Params = [
          {
            key: 'grant_type',
            value: grantType,
            type: 'string'
          },
          {
            key: 'accessTokenUrl',
            value: ensureString(oauth2.accessTokenUrl),
            type: 'string'
          },
          {
            key: 'refreshTokenUrl',
            value: ensureString(oauth2.refreshTokenUrl),
            type: 'string'
          },
          {
            key: 'clientId',
            value: ensureString(oauth2.clientId),
            type: 'string'
          },
          {
            key: 'clientSecret',
            value: ensureString(oauth2.clientSecret),
            type: 'string'
          },
          {
            key: 'scope',
            value: ensureString(oauth2.scope),
            type: 'string'
          },
          {
            key: 'state',
            value: ensureString(oauth2.state),
            type: 'string'
          },
          {
            key: 'tokenName',
            value: ensureString(oauth2.credentialsId),
            type: 'string'
          },
          {
            key: 'addTokenTo',
            value: oauth2.tokenPlacement === 'url' ? 'queryParams' : 'header',
            type: 'string'
          },
          {
            key: 'headerPrefix',
            // use tokenQueryKey when postman supports queryParams customization
            value: ensureString(oauth2.tokenHeaderPrefix),
            type: 'string'
          },
          {
            key: 'client_authentication',
            value: oauth2.credentialsPlacement === 'body' ? 'body' : 'header',
            type: 'string'
          },
          {
            key: 'authUrl',
            value: ensureString(oauth2.authorizationUrl),
            type: 'string'
          },
          {
            key: 'redirect_uri',
            value: ensureString(oauth2.callbackUrl),
            type: 'string'
          },
          {
            key: 'username',
            value: ensureString(oauth2.username),
            type: 'string'
          },
          {
            key: 'password',
            value: ensureString(oauth2.password),
            type: 'string'
          }
        ].filter((param) => param.value !== null && param.value !== undefined && param.value !== '');

        // Additional parameters (authorization/token/refresh) — only emitted when present
        const additionalParameters = oauth2.additionalParameters || {};
        if (additionalParameters.authorization?.length) {
          oauth2Params.push({
            key: 'authRequestParams',
            value: mapAdditionalParams(additionalParameters.authorization),
            type: 'any'
          });
        }
        if (additionalParameters.token?.length) {
          oauth2Params.push({
            key: 'tokenRequestParams',
            value: mapAdditionalParams(additionalParameters.token),
            type: 'any'
          });
        }
        if (additionalParameters.refresh?.length) {
          oauth2Params.push({
            key: 'refreshRequestParams',
            value: mapAdditionalParams(additionalParameters.refresh),
            type: 'any'
          });
        }

        return {
          type: 'oauth2',
          oauth2: oauth2Params
        };
      }
      default: {
        return isCollection ? undefined : {
          type: 'noauth'
        };
      }
    }
  };

  const generateRequestSection = (itemRequest) => {
    if (!itemRequest) {
      return {};
    }

    const requestObject = {
      method: itemRequest.method || 'GET',
      header: generateHeaders(itemRequest.headers),
      auth: generateAuth(itemRequest.auth, false),
      description: itemRequest.docs || '',
      // We sanitize the URL to make sure it's in the right format before passing it to the transformUrl func. This means changing backslashes to forward slashes and reducing multiple slashes to a single one, except in the protocol part.
      url: transformUrl(sanitizeUrl(itemRequest.url || ''), itemRequest.params || [])
    };

    if (itemRequest.body && itemRequest.body.mode !== 'none') {
      requestObject.body = generateBody(itemRequest.body, requestObject.header);
    }
    return requestObject;
  };

  const generateResponseExamples = (examples) => {
    if (!examples || !Array.isArray(examples)) {
      return [];
    }

    return map(examples, (example) => {
      if (!example) {
        return null;
      }

      const postmanResponse = {
        name: example.name || 'Example Response',
        originalRequest: generateOriginalRequest(example.request),
        status: example.response?.statusText || 'OK',
        code: parseInt(example.response?.status) || 200,
        header: generateResponseHeaders(example.response?.headers),
        cookie: [],
        body: example.response?.body?.content || ''
      };

      // Add preview language based on content type
      const contentType = getContentTypeFromHeaders(example.response?.headers);
      if (contentType) {
        if (contentType.includes('application/json')) {
          postmanResponse._postman_previewlanguage = 'json';
        } else if (contentType.includes('application/xml') || contentType.includes('text/xml')) {
          postmanResponse._postman_previewlanguage = 'xml';
        } else if (contentType.includes('text/html')) {
          postmanResponse._postman_previewlanguage = 'html';
        } else if (contentType.includes('text/plain')) {
          postmanResponse._postman_previewlanguage = 'text';
        }
      }

      return postmanResponse;
    }).filter(Boolean); // Remove null entries
  };

  const generateOriginalRequest = (request) => {
    if (!request) {
      return {
        method: 'GET',
        header: [],
        url: { raw: '', protocol: 'https', host: [], path: [] }
      };
    }

    const originalRequestObject = {
      method: request.method || 'GET',
      header: generateHeaders(request.headers),
      // We sanitize the URL to make sure it's in the right format before passing it to the transformUrl func. This means changing backslashes to forward slashes and reducing multiple slashes to a single one, except in the protocol part.
      url: transformUrl(sanitizeUrl(request.url || ''), request.params || [])
    };

    // Add body if it exists and is not 'none' mode
    if (request.body && request.body.mode !== 'none') {
      originalRequestObject.body = generateBody(request.body, originalRequestObject.header);
    }

    return originalRequestObject;
  };

  const generateResponseHeaders = (headers) => {
    if (!headers || !Array.isArray(headers)) {
      return [];
    }

    return map(headers, (header) => {
      return {
        key: header.name || '',
        value: header.value || '',
        name: header.name || '',
        description: header.description || '',
        type: 'text'
      };
    });
  };

  const getContentTypeFromHeaders = (headers) => {
    if (!headers || !Array.isArray(headers)) {
      return null;
    }

    const contentTypeHeader = headers.find((header) =>
      header.name && header.name.toLowerCase() === 'content-type');

    return contentTypeHeader ? contentTypeHeader.value : null;
  };

  const getDisabledSystemHeaders = (omitHeaders) => {
    if (!omitHeaders || !Array.isArray(omitHeaders) || omitHeaders.length === 0) {
      return null;
    }

    const disabledHeaders = {};
    omitHeaders.forEach((headerName) => {
      if (typeof headerName !== 'string') {
        return;
      }

      const name = headerName.trim();
      if (!name) {
        return;
      }

      disabledHeaders[name.toLowerCase()] = true;
    });

    return Object.keys(disabledHeaders).length > 0 ? disabledHeaders : null;
  };

  const generateItemSection = (itemsArray) => {
    if (!itemsArray || !Array.isArray(itemsArray)) {
      return [];
    }

    const sortedItems = sortItemsForExport(itemsArray);

    return map(sortedItems, (item) => {
      if (!item) {
        return null;
      }

      if (item.type === 'grpc-request') {
        return null;
      }

      if (item.type === 'folder') {
        const folderEvents = generateEventSection(item);
        const folderAuth = generateAuth(item.root?.request?.auth, false);
        return {
          name: item.name || 'Untitled Folder',
          ...(item.root?.docs ? { description: item.root.docs } : {}),
          item: generateItemSection(item.items),
          ...(folderAuth ? { auth: folderAuth } : {}),
          ...(folderEvents.length ? { event: folderEvents } : {})
        };
      } else if (isItemARequest(item)) {
        const requestEvents = generateEventSection(item.request);
        const method = (item.request?.method || 'GET').toUpperCase();
        const hasBody = item.request?.body && item.request.body.mode !== 'none';

        const methodsWithoutBody = ['GET', 'HEAD', 'OPTIONS'];
        const needsBodyPruningDisabled = hasBody && methodsWithoutBody.includes(method);
        const disabledSystemHeaders = getDisabledSystemHeaders(item.settings?.omitHeaders);

        const protocolProfileBehavior = {};
        if (needsBodyPruningDisabled) {
          protocolProfileBehavior.disableBodyPruning = true;
        }
        if (disabledSystemHeaders) {
          protocolProfileBehavior.disabledSystemHeaders = disabledSystemHeaders;
        }

        const postmanItem = {
          name: item.name || 'Untitled Request',
          ...(Object.keys(protocolProfileBehavior).length > 0 ? { protocolProfileBehavior } : {}),
          request: generateRequestSection(item.request),
          ...(requestEvents.length ? { event: requestEvents } : {})
        };

        // Add examples (responses) if they exist
        if (item.examples && Array.isArray(item.examples) && item.examples.length > 0) {
          postmanItem.response = generateResponseExamples(item.examples);
        }

        return postmanItem;
      }
      return null;
    }).filter(Boolean);
  };
  const collectionToExport = {};
  collectionToExport.info = generateInfoSection();
  collectionToExport.item = generateItemSection(collection.items);
  collectionToExport.variable = generateCollectionVars(collection);
  collectionToExport.auth = generateAuth(collection.root?.request?.auth, true);
  const collectionEvents = generateEventSection(collection.root);
  if (collectionEvents.length) {
    collectionToExport.event = collectionEvents;
  }
  return collectionToExport;
};

export default brunoToPostman;
