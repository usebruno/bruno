/**
 * Electron-free request engine (C-lite proof of concept).
 *
 * Ported from ipc/network/index.js (commit a89cf1ba9); engine/copied-from.spec.js
 * fails when that file changes, so pipeline changes are reviewed for porting.
 *
 * A decoupled copy of the HTTP pipeline in `ipc/network/index.js`
 * (prepare → pre-request script → configure → send → post-response vars/script →
 * assertions → tests). Everything the original reached through Electron or a
 * store is supplied by the host as an adapter:
 *
 *   settings  – preferences, bruno.json config, system proxy, app version
 *   events    – progress, console and variable events (the main host forwards them to the window)
 *   oauth2    – OAuth2 token acquisition (the main host may open a login window)
 *
 * Mutable state lives in an execution context:
 *
 *   context.cookieStore      – cookie jar owned by this context
 *   context.collection       – collection snapshot (scripts may change its variables)
 *   context.envVars          – environment variables
 *   context.runtimeVariables – runtime variables
 *   context.processEnvVars   – process.env snapshot
 *
 * The main process can build one default context that mirrors today's behaviour;
 * a load-test worker builds one context per virtual user.
 */
const path = require('node:path');
const axios = require('axios');
const qs = require('qs');
const { get, extend, cloneDeep } = require('lodash');
const { NtlmClient } = require('axios-ntlm');
const {
  VarsRuntime,
  AssertRuntime,
  ScriptRuntime,
  TestRuntime,
  getUnresolvedVariableCollector
} = require('@usebruno/js');
const { encodeUrl, hasExplicitScheme, DEFAULT_MAX_REDIRECTS, buildFormUrlEncodedPayload, isFormData, getMediaType, extractBoundaryFromContentType } = require('@usebruno/common').utils;
const { refreshExplicitHeaderNames } = require('@usebruno/common');
const {
  applyOAuth1ToRequest,
  addDigestInterceptor,
  addEdgeGridInterceptor,
  applySentHeadersToRequest,
  measureResponseTime,
  resolveRequestHttpVersion
} = require('@usebruno/requests');
const { interpolateString } = require('../ipc/network/interpolate-string');
const interpolateVars = require('../ipc/network/interpolate-vars');
const { resolveAwsV4Credentials, addAwsV4Interceptor } = require('../ipc/network/awsv4auth-helper');
const { applyCollectionVarsToCollectionRoot } = require('../ipc/network/apply-collection-vars');
const { parseDataFromResponse, isBinaryRequestBody } = require('../utils/common');
const { createFormData } = require('../utils/form-data');
const { prepareRequest } = require('./prepare-request');
const { resolveInheritedSettings, findItemInCollectionByPathname, getJsSandboxRuntime } = require('./collection-utils');
const { getCertsAndProxyConfig, buildCertsAndProxyConfig } = require('./cert-utils');
const { makeAxiosInstance, completeOpenHop } = require('./axios-instance');

const ERROR_OCCURRED_WHILE_EXECUTING_REQUEST = 'Error occurred while executing the request!';

const DEFAULT_STAGE_OPTIONS = {
  runScripts: true,
  runPostResponseVars: true,
  runAssertions: true,
  runTests: true,
  parseResponseBody: true
};

const readStream = (stream) => new Promise((resolve, reject) => {
  const chunks = [];
  stream.on('data', (chunk) => chunks.push(chunk));
  stream.on('close', () => {
    const buffer = Buffer.concat(chunks);
    resolve(buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength));
  });
  stream.on('error', reject);
});

// Consume the body so the socket is released, without keeping the bytes.
const drainStream = (stream) => new Promise((resolve) => {
  let size = 0;
  stream.on('data', (chunk) => {
    size += chunk.length;
  });
  stream.on('close', () => resolve(size));
  stream.on('error', () => resolve(size));
  stream.resume();
});

const summarizeResults = (results = []) => {
  let passed = 0;
  let failed = 0;
  for (const result of results || []) {
    if (result?.status === 'pass') passed++;
    else failed++;
  }
  return { passed, failed };
};

const applyOAuth2Token = (request, { tokenSource, tokenPlacement, tokenHeaderPrefix, tokenQueryKey }, credentials) => {
  const tokenValue = tokenSource === 'id_token' ? credentials?.id_token : credentials?.access_token;
  if (!tokenValue) return;

  if (tokenPlacement === 'header') {
    request.headers['Authorization'] = `${tokenHeaderPrefix} ${tokenValue}`.trim();
    return;
  }

  try {
    const url = new URL(request.url);
    url.searchParams.set(tokenQueryKey, tokenValue);
    request.url = url.toString();
  } catch (error) { }
};

const oauth2CacheKey = (requestCopy) => {
  const oauth2 = requestCopy?.oauth2 || {};
  return `${oauth2.credentialsId || 'credentials'}::${oauth2.accessTokenUrl || oauth2.authorizationUrl || ''}`;
};

const createEngine = ({ settings, events, oauth2 }) => {
  const emit = (type, payload) => events?.emit(type, payload);

  const onConsoleLog = (type, args) => emit('console-log', { type, args });

  const sendVariableUpdates = (result, context) => {
    if (!result) return;
    if (result.runtimeVariables) emit('runtime-variables-update', { runtimeVariables: result.runtimeVariables });
    if (result.envVariables) emit('script-environment-update', { envVariables: result.envVariables });
    if (result.globalEnvironmentVariables) {
      context.collection.globalEnvironmentVariables = result.globalEnvironmentVariables;
      emit('global-environment-variables-update', { globalEnvironmentVariables: result.globalEnvironmentVariables });
    }
    if (result.collectionVariables) {
      applyCollectionVarsToCollectionRoot(context.collection, result.collectionVariables);
      emit('collection-variables-update', { collectionVariables: result.collectionVariables });
    }
  };

  const getScriptingConfig = (collection) => {
    const brunoConfig = settings.getBrunoConfig(collection.uid, collection);
    const scriptingConfig = cloneDeep(get(brunoConfig, 'scripts', {}));
    scriptingConfig.runtime = getJsSandboxRuntime(collection);
    scriptingConfig.cacheModules = false;
    return scriptingConfig;
  };

  const certsAndProxyArgs = (context, request) => ({
    settings,
    collectionUid: context.collection.uid,
    collection: context.collection,
    request,
    envVars: context.envVars,
    runtimeVariables: context.runtimeVariables,
    processEnvVars: context.processEnvVars,
    collectionPath: context.collection.pathname,
    globalEnvironmentVariables: context.collection.globalEnvironmentVariables
  });

  const resolveOAuth2 = async (context, request, certsAndProxyConfig) => {
    const requestCopy = cloneDeep(request);
    const { collection, envVars, runtimeVariables, processEnvVars } = context;
    const { promptVariables = {} } = collection;
    const { accessTokenUrl, refreshTokenUrl, grantType } = requestCopy.oauth2 || {};
    const interpolationScope = {
      globalEnvironmentVariables: collection.globalEnvironmentVariables,
      collectionVariables: requestCopy.collectionVariables,
      envVars,
      folderVariables: requestCopy.folderVariables,
      requestVariables: requestCopy.requestVariables,
      runtimeVariables,
      processEnvVars,
      promptVariables
    };

    const baseConfig = certsAndProxyConfig || await getCertsAndProxyConfig(certsAndProxyArgs(context, requestCopy));
    let certsAndProxyConfigForTokenUrl = baseConfig;
    let certsAndProxyConfigForRefreshUrl = baseConfig;
    if (accessTokenUrl && grantType !== 'implicit') {
      const url = interpolateString(accessTokenUrl, interpolationScope);
      certsAndProxyConfigForTokenUrl = await getCertsAndProxyConfig(certsAndProxyArgs(context, { ...requestCopy, url }));
    }
    const tokenUrlForRefresh = refreshTokenUrl || accessTokenUrl;
    if (tokenUrlForRefresh && grantType !== 'implicit') {
      const url = interpolateString(tokenUrlForRefresh, interpolationScope);
      certsAndProxyConfigForRefreshUrl = await getCertsAndProxyConfig(certsAndProxyArgs(context, { ...requestCopy, url }));
    }

    interpolateVars(requestCopy, envVars, runtimeVariables, processEnvVars, promptVariables);
    const cacheKey = oauth2CacheKey(requestCopy);
    const result = await oauth2.getToken({
      grantType,
      request: requestCopy,
      collectionUid: collection.uid,
      cacheKey,
      certsAndProxyConfigForTokenUrl,
      certsAndProxyConfigForRefreshUrl
    });
    return { ...result, cacheKey };
  };

  // Port of `configureRequest` from ipc/network/index.js.
  const configureRequest = async (context, request) => {
    const { collection } = context;
    if (!request.url.startsWith('{{') && !hasExplicitScheme(request.url)) {
      request.url = `http://${request.url}`;
    }

    const certsAndProxyConfig = await getCertsAndProxyConfig(certsAndProxyArgs(context, request));

    const followRedirects = request.settings?.followRedirects ?? true;
    const forwardAuthorizationHeader = request.settings?.forwardAuthorizationHeader ?? true;
    let requestMaxRedirects = request.settings?.maxRedirects ?? request.maxRedirects ?? DEFAULT_MAX_REDIRECTS;
    if (typeof requestMaxRedirects !== 'number' || requestMaxRedirects < 0) {
      requestMaxRedirects = DEFAULT_MAX_REDIRECTS;
    }
    if (!followRedirects) {
      requestMaxRedirects = 0;
    }
    request.maxRedirects = 0;

    const { proxyMode, proxyModeReason, proxyConfig, httpsAgentRequestFields, interpolationOptions } = certsAndProxyConfig;
    // Collection setting (bruno.json http.version) overrides the app preference, as in the app.
    // NTLM always uses HTTP/1.1.
    const httpVersionMode = resolveRequestHttpVersion({
      usesNtlm: Boolean(request.ntlmConfig),
      collectionHttpVersion: get(settings.getBrunoConfig(collection.uid, collection), 'http.version'),
      fallback: settings.getHttpVersion()
    });
    const axiosInstance = makeAxiosInstance({
      proxyMode,
      proxyModeReason,
      proxyConfig,
      requestMaxRedirects,
      httpsAgentRequestFields,
      interpolationOptions,
      followRedirects,
      forwardAuthorizationHeader,
      appVersion: settings.getAppVersion(),
      cookieStore: context.cookieStore,
      cacheSslSession: settings.isSslSessionCachingEnabled(),
      httpVersionMode
    });

    if (request.ntlmConfig) {
      const ntlmInstance = NtlmClient(request.ntlmConfig, {});
      axiosInstance.defaults.adapter = (config) => ntlmInstance.request({ ...config, adapter: axios.getAdapter('http') });
      delete request.ntlmConfig;
    }

    if (request.oauth1config) {
      try {
        applyOAuth1ToRequest(request, collection.pathname);
      } catch (error) {
        throw new Error(`OAuth1 signing failed: ${error.message}`);
      }
    }

    if (request.oauth2) {
      const { credentials, url, credentialsId, debugInfo } = await resolveOAuth2(context, request, certsAndProxyConfig);
      request.oauth2Credentials = { credentials, url, collectionUid: collection.uid, credentialsId, debugInfo, folderUid: request.oauth2Credentials?.folderUid };
      applyOAuth2Token(request, request.oauth2, credentials);
    }

    if (request.awsv4config) {
      request.awsv4config = await resolveAwsV4Credentials(request);
      addAwsV4Interceptor(axiosInstance, request);
      delete request.awsv4config;
    }

    if (request.digestConfig) {
      addDigestInterceptor(axiosInstance, request);
    }

    if (request.edgeGridConfig) {
      addEdgeGridInterceptor(axiosInstance, request);
      delete request.edgeGridConfig;
    }

    const resolvedSettings = resolveInheritedSettings(request.settings || {}, settings.getRequestTimeout());
    request.timeout = resolvedSettings.timeout;

    if (context.cookieStore.shouldSend()) {
      const cookieString = context.cookieStore.getCookieString(request.url);
      if (cookieString && typeof cookieString === 'string' && cookieString.length) {
        const existingCookieHeaderName = Object.keys(request.headers).find((name) => name.toLowerCase() === 'cookie');
        const existingCookieString = existingCookieHeaderName ? request.headers[existingCookieHeaderName] : '';
        const parseCookies = (str) => str.split(';').reduce((cookies, cookie) => {
          const [name, ...rest] = cookie.split('=');
          if (name && name.trim()) {
            cookies[name.trim()] = rest.join('=').trim();
          }
          return cookies;
        }, {});
        const mergedCookies = { ...parseCookies(existingCookieString), ...parseCookies(cookieString) };
        request.headers[existingCookieHeaderName || 'Cookie'] = Object.entries(mergedCookies)
          .map(([name, value]) => `${name}=${value}`)
          .join('; ');
      }
    }

    if (request.apiKeyAuthValueForQueryParams && request.apiKeyAuthValueForQueryParams.placement === 'queryparams') {
      const urlObj = new URL(request.url);
      const apiKeyInterpolationOptions = {
        ...interpolationOptions,
        onUnresolved: getUnresolvedVariableCollector(request)
      };
      const key = interpolateString(request.apiKeyAuthValueForQueryParams.key, apiKeyInterpolationOptions);
      const value = interpolateString(request.apiKeyAuthValueForQueryParams.value, apiKeyInterpolationOptions);
      urlObj.searchParams.set(key, value);
      request.url = urlObj.toString();
    }

    return axiosInstance;
  };

  // Port of the body-shaping half of `runPreRequest` (after the script runs).
  const finalizeRequestBody = (context, request) => {
    const { collection, envVars, runtimeVariables, processEnvVars } = context;
    interpolateVars(request, envVars, runtimeVariables, processEnvVars, collection.promptVariables || {});

    if (!hasExplicitScheme(request.url)) {
      request.url = `http://${request.url}`;
    }
    if (request.settings?.encodeUrl) {
      request.url = encodeUrl(request.url);
    }
    if (request.mode === 'graphql' && typeof request.data?.variables === 'string') {
      try {
        request.data.variables = JSON.parse(request.data.variables);
      } catch (err) {
        throw new Error(`Failed to parse GraphQL variables: ${err.message}`);
      }
    }

    const contentTypeHeader = Object.keys(request.headers).find((name) => name.toLowerCase() === 'content-type');
    const contentType = contentTypeHeader ? request.headers[contentTypeHeader] : '';
    const mediaType = getMediaType(contentType);

    if (mediaType === 'application/x-www-form-urlencoded') {
      if (Array.isArray(request.data)) {
        request.data = buildFormUrlEncodedPayload(request.data);
      } else if (typeof request.data !== 'string' && !isBinaryRequestBody(request.data)) {
        request.data = qs.stringify(request.data, { arrayFormat: 'repeat' });
      }
    }

    if (mediaType.startsWith('multipart/')) {
      if (typeof request.data !== 'string' && !isFormData(request.data) && !isBinaryRequestBody(request.data)) {
        request._originalMultipartData = request.data;
        request.collectionPath = collection.pathname;
        const existingBoundary = extractBoundaryFromContentType(contentType);
        const form = createFormData(request.data, collection.pathname, existingBoundary);
        request.data = form;
        if (contentType !== 'multipart/form-data') {
          const formHeaders = form.getHeaders();
          formHeaders['content-type'] = existingBoundary ? contentType : `${contentType}; boundary=${form.getBoundary()}`;
          form.getHeaders = () => formHeaders;
        }
        extend(request.headers, form.getHeaders());
      }
    }
  };

  const findItemByRelativePath = (collection, relativeItemPathname) => {
    const base = path.join(collection.pathname, relativeItemPathname);
    const candidates = /\.(bru|yml|yaml)$/.test(base) ? [base] : [`${base}.bru`, `${base}.yml`, `${base}.yaml`];
    for (const candidate of candidates) {
      const found = findItemInCollectionByPathname(collection, candidate);
      if (found) return found;
    }
    return null;
  };

  /**
   * Stage 1: build the request and run everything that happens before sending.
   */
  const prepare = async ({ item, context, signal, options = DEFAULT_STAGE_OPTIONS, runRequestByItemPathname }) => {
    const abortController = new AbortController();
    if (signal) {
      if (signal.aborted) abortController.abort();
      else signal.addEventListener('abort', () => abortController.abort(), { once: true });
    }

    const { collection } = context;
    const request = await prepareRequest(item, collection, abortController);
    request.__bruno__executionMode = 'standalone';
    request.responseType = 'stream';
    request.signal = abortController.signal;

    const scriptingConfig = getScriptingConfig(collection);
    request.certsAndProxyConfig = await buildCertsAndProxyConfig({
      settings,
      collectionUid: collection.uid,
      collection,
      collectionPath: collection.pathname,
      envVars: context.envVars,
      runtimeVariables: context.runtimeVariables,
      processEnvVars: context.processEnvVars,
      request
    });

    let preRequestResults = null;
    const requestScript = get(request, 'script.req');
    if (options.runScripts && requestScript?.length) {
      const scriptRuntime = new ScriptRuntime({ runtime: scriptingConfig.runtime });
      const scriptResult = await scriptRuntime.runRequestScript(
        requestScript,
        request,
        context.envVars,
        context.runtimeVariables,
        collection.pathname,
        onConsoleLog,
        context.processEnvVars,
        scriptingConfig,
        runRequestByItemPathname,
        collection.name
      );
      sendVariableUpdates(scriptResult, context);
      preRequestResults = scriptResult?.results || null;
    }

    finalizeRequestBody(context, request);
    const axiosInstance = await configureRequest(context, request);

    if (request.oauth2Credentials?.credentials && request.oauth2Credentials?.credentialsId) {
      const { credentialsId, credentials } = request.oauth2Credentials;
      request.oauth2CredentialVariables = request.oauth2CredentialVariables || {};
      Object.entries(credentials).forEach(([key, value]) => {
        request.oauth2CredentialVariables[`$oauth2.${credentialsId}.${key}`] = value;
      });
    }

    return { request, axiosInstance, scriptingConfig, preRequestResults, abortController };
  };

  /**
   * Stage 2: send. Returns a compact result, plus the parsed response when the
   * caller needs it for the post-response stage.
   */
  const send = async ({ prepared, context, options = DEFAULT_STAGE_OPTIONS }) => {
    const { request, axiosInstance } = prepared;
    const startedAt = performance.now();
    let response;
    let bodySize = 0;

    try {
      response = await axiosInstance(refreshExplicitHeaderNames(request));
    } catch (error) {
      if (axios.isCancel(error) || error?.code === 'ERR_CANCELED') {
        return { cancelled: true, error: 'REQUEST_CANCELLED', durationMs: performance.now() - startedAt };
      }
      if (!error?.response) {
        return {
          errorKind: 'transport',
          error: error?.message || ERROR_OCCURRED_WHILE_EXECUTING_REQUEST,
          code: error?.code,
          durationMs: performance.now() - startedAt
        };
      }
      response = error.response;
    }

    if (options.parseResponseBody) {
      response.data = await readStream(response.data);
      completeOpenHop(response.config);
      const { data, dataBuffer } = parseDataFromResponse(response, request.__brunoDisableParsingResponseJson);
      response.data = data;
      response.dataBuffer = dataBuffer;
      bodySize = dataBuffer.length;
    } else {
      bodySize = await drainStream(response.data);
      completeOpenHop(response.config);
      response.data = null;
      response.dataBuffer = Buffer.alloc(0);
    }

    const responseTime = measureResponseTime(response.config.metadata);
    response.responseTime = responseTime;

    if (context.cookieStore.shouldStore()) {
      const setCookie = response.headers['set-cookie'];
      const setCookieHeaders = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [];
      for (const header of setCookieHeaders) {
        if (typeof header === 'string' && header.length) context.cookieStore.add(header, request.url);
      }
    }

    return {
      status: response.status,
      statusText: response.statusText,
      httpVersion: response.httpVersion || response?.request?.res?.httpVersion || '1.1',
      durationMs: responseTime ?? performance.now() - startedAt,
      size: bodySize,
      response
    };
  };

  /**
   * Stage 3: post-response vars, script, assertions and tests.
   */
  const afterResponse = async ({ prepared, response, context, options = DEFAULT_STAGE_OPTIONS, runRequestByItemPathname }) => {
    const { request, scriptingConfig } = prepared;
    const { collection } = context;
    applySentHeadersToRequest(request, response);
    const outcome = { postResponseResults: null, assertionResults: null, testResults: null, scriptErrors: [] };

    const postResponseVars = get(request, 'vars.res', []);
    if (options.runPostResponseVars && postResponseVars?.length) {
      const varsRuntime = new VarsRuntime({ runtime: scriptingConfig.runtime });
      const result = varsRuntime.runPostResponseVars(postResponseVars, request, response, context.envVars, context.runtimeVariables, collection.pathname, context.processEnvVars);
      sendVariableUpdates(result, context);
      if (result?.error) outcome.scriptErrors.push({ phase: 'post-response-vars', message: String(result.error) });
    }

    const responseScript = get(request, 'script.res');
    if (options.runScripts && responseScript?.length) {
      try {
        const scriptRuntime = new ScriptRuntime({ runtime: scriptingConfig.runtime });
        const result = await scriptRuntime.runResponseScript(
          responseScript,
          request,
          response,
          context.envVars,
          context.runtimeVariables,
          collection.pathname,
          onConsoleLog,
          context.processEnvVars,
          scriptingConfig,
          runRequestByItemPathname,
          collection.name
        );
        sendVariableUpdates(result, context);
        outcome.postResponseResults = result?.results || null;
      } catch (error) {
        if (error?.partialResults) outcome.postResponseResults = error.partialResults.results;
        outcome.scriptErrors.push({ phase: 'post-response', message: error?.message });
      }
    }

    const assertions = get(request, 'assertions');
    if (options.runAssertions && assertions) {
      const assertRuntime = new AssertRuntime({ runtime: scriptingConfig.runtime });
      outcome.assertionResults = assertRuntime.runAssertions(assertions, request, response, context.envVars, context.runtimeVariables, context.processEnvVars);
    }

    const testFile = get(request, 'tests');
    if (options.runTests && typeof testFile === 'string' && testFile.length) {
      try {
        const testRuntime = new TestRuntime({ runtime: scriptingConfig.runtime });
        const result = await testRuntime.runTests(
          testFile,
          request,
          response,
          context.envVars,
          context.runtimeVariables,
          collection.pathname,
          onConsoleLog,
          context.processEnvVars,
          scriptingConfig,
          runRequestByItemPathname,
          collection.name
        );
        sendVariableUpdates(result, context);
        outcome.testResults = result?.results || null;
      } catch (error) {
        if (error?.partialResults) outcome.testResults = error.partialResults.results;
        outcome.scriptErrors.push({ phase: 'tests', message: error?.message });
      }
    }

    return outcome;
  };

  /**
   * Full pipeline for one item, as the Runner executes it.
   */
  const runRequest = async ({ item, context, signal, options = DEFAULT_STAGE_OPTIONS, depth = 0 }) => {
    const runRequestByItemPathname = async (relativeItemPathname) => {
      if (depth > 5) throw new Error('bru.runRequest: maximum nesting depth reached');
      const nested = findItemByRelativePath(context.collection, relativeItemPathname);
      if (!nested) throw new Error(`bru.runRequest: invalid request path - ${relativeItemPathname}`);
      const result = await runRequest({ item: cloneDeep(nested), context, signal, options, depth: depth + 1 });
      return result.response
        ? {
            status: result.response.status,
            statusText: result.response.statusText,
            headers: result.response.headers,
            data: result.response.data,
            duration: result.durationMs,
            size: result.size
          }
        : { error: result.error };
    };

    const startedAt = performance.now();
    let prepared;
    try {
      prepared = await prepare({ item, context, signal, options, runRequestByItemPathname });
    } catch (error) {
      return { phase: 'pre-request', errorKind: 'script', error: error?.message || String(error), durationMs: performance.now() - startedAt };
    }

    const sent = await send({ prepared, context, options });
    if (!sent.response) {
      return { ...sent, phase: 'send', checks: summarizeResults(prepared.preRequestResults) };
    }

    const outcome = await afterResponse({ prepared, response: sent.response, context, options, runRequestByItemPathname });
    const checks = summarizeResults([
      ...(prepared.preRequestResults || []),
      ...(outcome.postResponseResults || []),
      ...(outcome.assertionResults || []),
      ...(outcome.testResults || [])
    ]);

    return {
      phase: 'done',
      status: sent.status,
      statusText: sent.statusText,
      httpVersion: sent.httpVersion,
      durationMs: sent.durationMs,
      size: sent.size,
      checks,
      scriptErrors: outcome.scriptErrors,
      response: options.parseResponseBody ? sent.response : null
    };
  };

  return { prepare, send, afterResponse, runRequest, resolveOAuth2 };
};

module.exports = {
  createEngine,
  DEFAULT_STAGE_OPTIONS,
  oauth2CacheKey
};
