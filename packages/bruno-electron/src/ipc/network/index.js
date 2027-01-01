const { setTimeout } = require('node:timers/promises');
const https = require('https');
const axios = require('axios');
const path = require('path');
const { applyOAuth1ToRequest } = require('@usebruno/requests');
const { buildScriptedEntry } = require('@usebruno/requests').scripting;
const qs = require('qs');
const contentDispositionParser = require('content-disposition');
const mime = require('mime-types');
const { app, ipcMain } = require('electron');
const { each, get, extend, cloneDeep, merge, omit } = require('lodash');
const { NtlmClient } = require('axios-ntlm');
const { VarsRuntime, AssertRuntime, ScriptRuntime, TestRuntime, formatErrorWithContextV2, trackUnresolvedVariables, getUnresolvedVariableCollector } = require('@usebruno/js');
const { encodeUrl, hasExplicitScheme, DEFAULT_MAX_REDIRECTS } = require('@usebruno/common').utils;
const { extractPromptVariables } = require('@usebruno/common').utils;
const { interpolateString } = require('./interpolate-string');
const { resolveAwsV4Credentials, addAwsV4Interceptor } = require('./awsv4auth-helper');
const {
  addDigestInterceptor,
  addEdgeGridInterceptor,
  applySentHeadersToRequest,
  measureResponseTime,
  resolveRequestHttpVersion,
  getCollectionHttpVersion,
  resolveHttpVersionSource,
  getHttpVersionError
} = require('@usebruno/requests');
const prepareGqlIntrospectionRequest = require('./prepare-gql-introspection-request');
const { prepareRequest } = require('./prepare-request');
const { buildScriptResponse, applyRequestSent } = require('./stored-response');
const interpolateVars = require('./interpolate-vars');
const { applyCollectionVarsToCollectionRoot } = require('./apply-collection-vars');
const { makeAxiosInstance, completeOpenHop } = require('./axios-instance');
const { refreshExplicitHeaderNames } = require('@usebruno/common');
const { resolveInheritedSettings } = require('../../utils/collection');
const { cancelTokens, saveCancelToken, deleteCancelToken } = require('../../utils/cancel-token');
const { uuid, safeStringifyJSON, safeParseJSON, parseDataFromResponse, parseDataFromRequest, isBinaryRequestBody } = require('../../utils/common');
const { chooseFileToSave, writeFile, getCollectionFormat, hasRequestExtension } = require('../../utils/filesystem');
const { addCookieToJar, getDomainsWithCookies, getCookieStringForUrl } = require('../../utils/cookies');
const { createFormData } = require('../../utils/form-data');
const { createSseEventParser } = require('../../utils/sse-event-parser');
const { findItemInCollectionByPathname, sortFolder, getAllRequestsInFolderRecursively, getEnvVars, getTreePathFromCollectionToItem, getEffectiveTagsByUid, mergeVars, sortByNameThenSequence } = require('../../utils/collection');
const { getOAuth2TokenUsingAuthorizationCode, getOAuth2TokenUsingClientCredentials, getOAuth2TokenUsingPasswordCredentials, getOAuth2TokenUsingImplicitGrant, updateCollectionOauth2Credentials, clearOauth2CredentialsByCredentialsId } = require('../../utils/oauth2');
const { preferencesUtil } = require('../../store/preferences');
const { getProcessEnvVars } = require('../../store/process-env');
const { getBrunoConfig } = require('../../store/bruno-config');
const Oauth2Store = require('../../store/oauth2');
const { isRequestTagsIncluded } = require('@usebruno/common');
const { cookiesStore } = require('../../store/cookies');
const registerGrpcEventHandlers = require('./grpc-event-handlers');
const { registerWsEventHandlers } = require('./ws-event-handlers');
const { getCertsAndProxyConfig, buildCertsAndProxyConfig } = require('./cert-utils');
const { easterEggResponse } = require('../../utils/woof');
const { createRunnerLogEmitters } = require('./runner-log');
const { buildFormUrlEncodedPayload, isFormData, getMediaType, extractBoundaryFromContentType } = require('@usebruno/common').utils;
const { requestLogs } = require('../../services/request-logs');
const { notifyIfStored } = require('../sqlite');

const ERROR_OCCURRED_WHILE_EXECUTING_REQUEST = 'Error occurred while executing the request!';

const saveCookies = (url, headers) => {
  if (preferencesUtil.shouldStoreCookies()) {
    let setCookieHeaders = [];
    if (headers['set-cookie']) {
      setCookieHeaders = Array.isArray(headers['set-cookie'])
        ? headers['set-cookie']
        : [headers['set-cookie']];
      for (const setCookieHeader of setCookieHeaders) {
        if (typeof setCookieHeader === 'string' && setCookieHeader.length) {
          addCookieToJar(setCookieHeader, url);
        }
      }
    }
  }
};

// Duplicated as getJsSandboxRuntime in utils/collection.js; keep the two in sync.
const getJsSandboxRuntime = (collection) => {
  const securityConfig = get(collection, 'securityConfig', {});

  if (securityConfig.jsSandboxMode === 'developer') {
    return 'nodevm';
  }

  // default runtime is `quickjs`
  return 'quickjs';
};

const hasStreamHeaders = (headers) => {
  const headerSplit = (headers.get('content-type') ?? '').split(';').map((d) => d.trim());
  return headerSplit.indexOf('text/event-stream') > -1;
};

const buildResponseBodyFromStreamChunks = (sseChunks, headers, disableParsingResponseJson) => {
  const dataBuffer = Buffer.concat(sseChunks);
  const { data } = parseDataFromResponse({ data: dataBuffer, headers }, disableParsingResponseJson);
  return { data, dataBuffer };
};

const promisifyStream = async (stream, abortController, closeOnFirst) => {
  const chunks = [];

  return new Promise((resolve, reject) => {
    const doResolve = () => {
      const fullBuffer = Buffer.concat(chunks);
      resolve(fullBuffer.buffer.slice(fullBuffer.byteOffset, fullBuffer.byteOffset + fullBuffer.byteLength));
    };

    stream.on('data', (chunk) => {
      chunks.push(chunk);

      if (closeOnFirst) {
        doResolve();

        if (abortController) {
          abortController.abort();
        }
      }
    });

    stream.on('close', doResolve);
    stream.on('error', (err) => reject(err));
  });
};

const configureRequest = async (
  collectionUid,
  collection,
  request,
  envVars,
  runtimeVariables,
  processEnvVars,
  collectionPath,
  globalEnvironmentVariables
) => {
  const hasVariables = request.url.startsWith('{{');
  if (!hasVariables && !hasExplicitScheme(request.url)) {
    request.url = `http://${request.url}`;
  }

  const certsAndProxyConfig = await getCertsAndProxyConfig({
    collectionUid,
    collection,
    request,
    envVars,
    runtimeVariables,
    processEnvVars,
    collectionPath,
    globalEnvironmentVariables
  });

  // Get followRedirects setting, default to true for backward compatibility
  const followRedirects = request.settings?.followRedirects ?? true;

  // Get forwardAuthorizationHeader setting, default to true for backward compatibility
  const forwardAuthorizationHeader = request.settings?.forwardAuthorizationHeader ?? true;

  // Get maxRedirects from request settings, fallback to request.maxRedirects, then default to 5
  let requestMaxRedirects = request.settings?.maxRedirects ?? request.maxRedirects ?? DEFAULT_MAX_REDIRECTS;

  // Ensure it's a valid number
  if (typeof requestMaxRedirects !== 'number' || requestMaxRedirects < 0) {
    requestMaxRedirects = DEFAULT_MAX_REDIRECTS;
  }

  // If followRedirects is disabled, set maxRedirects to 0 to disable all redirects
  if (!followRedirects) {
    requestMaxRedirects = 0;
  }

  request.maxRedirects = 0;

  const { promptVariables = {} } = collection;
  let { proxyMode, proxyModeReason, proxyConfig, httpsAgentRequestFields, interpolationOptions } = certsAndProxyConfig;

  // Resolve the HTTP version. The collection setting overrides the app preference; graphql requests
  // use the collection's GraphQL setting (requestSettings.graphql.httpVersion), others the HTTP setting.
  // NTLM always uses HTTP/1.1.
  const brunoConfig = getBrunoConfig(collectionUid, collection);
  const collectionHttpVersion = getCollectionHttpVersion(brunoConfig, request.mode);
  const httpVersionMode = resolveRequestHttpVersion({
    usesNtlm: Boolean(request.ntlmConfig),
    collectionHttpVersion,
    fallback: preferencesUtil.getHttpVersion()
  });
  // Kept so a failed request can say which setting chose its HTTP version.
  request.__brunoHttpVersion = { mode: httpVersionMode, source: resolveHttpVersionSource(collectionHttpVersion) };

  const axiosInstance = makeAxiosInstance({
    proxyMode,
    proxyModeReason,
    proxyConfig,
    requestMaxRedirects,
    httpsAgentRequestFields,
    interpolationOptions,
    followRedirects,
    forwardAuthorizationHeader,
    httpVersionMode
  });

  if (request.ntlmConfig) {
    const ntlmInstance = NtlmClient(request.ntlmConfig, {});
    axiosInstance.defaults.adapter = (config) => ntlmInstance.request({ ...config, adapter: axios.getAdapter('http') });
    delete request.ntlmConfig;
  }

  if (request.oauth1config) {
    try {
      applyOAuth1ToRequest(request, collectionPath);
    } catch (error) {
      throw new Error(`OAuth1 signing failed: ${error.message}`);
    }
  }

  if (request.oauth2) {
    let requestCopy = cloneDeep(request);
    const { oauth2: { grantType, tokenPlacement, tokenHeaderPrefix, tokenQueryKey, tokenSource, accessTokenUrl, refreshTokenUrl } = {}, collectionVariables, folderVariables, requestVariables } = requestCopy || {};

    // Get cert/proxy configs for token and refresh URLs
    let certsAndProxyConfigForTokenUrl = certsAndProxyConfig;
    let certsAndProxyConfigForRefreshUrl = certsAndProxyConfig;

    if (accessTokenUrl && grantType !== 'implicit') {
      const interpolatedTokenUrl = interpolateString(accessTokenUrl, {
        globalEnvironmentVariables,
        collectionVariables,
        envVars,
        folderVariables,
        requestVariables,
        runtimeVariables,
        processEnvVars,
        promptVariables
      });
      const tokenRequestForConfig = { ...requestCopy, url: interpolatedTokenUrl };
      certsAndProxyConfigForTokenUrl = await getCertsAndProxyConfig({
        collectionUid,
        collection,
        request: tokenRequestForConfig,
        envVars,
        runtimeVariables,
        processEnvVars,
        collectionPath,
        globalEnvironmentVariables
      });
    }

    const tokenUrlForRefresh = refreshTokenUrl || accessTokenUrl;
    if (tokenUrlForRefresh && grantType !== 'implicit') {
      const interpolatedRefreshUrl = interpolateString(tokenUrlForRefresh, {
        globalEnvironmentVariables,
        collectionVariables,
        envVars,
        folderVariables,
        requestVariables,
        runtimeVariables,
        processEnvVars,
        promptVariables
      });
      const refreshRequestForConfig = { ...requestCopy, url: interpolatedRefreshUrl };
      certsAndProxyConfigForRefreshUrl = await getCertsAndProxyConfig({
        collectionUid,
        collection,
        request: refreshRequestForConfig,
        envVars,
        runtimeVariables,
        processEnvVars,
        collectionPath,
        globalEnvironmentVariables
      });
    }

    let credentials, credentialsId, oauth2Url, debugInfo;
    switch (grantType) {
      case 'authorization_code':
        interpolateVars(requestCopy, envVars, runtimeVariables, processEnvVars, promptVariables);
        ({ credentials, url: oauth2Url, credentialsId, debugInfo } = await getOAuth2TokenUsingAuthorizationCode({ request: requestCopy, collectionUid, certsAndProxyConfigForTokenUrl, certsAndProxyConfigForRefreshUrl }));
        request.oauth2Credentials = { credentials, url: oauth2Url, collectionUid, credentialsId, debugInfo, folderUid: request.oauth2Credentials?.folderUid };
        {
          const tokenValue = tokenSource === 'id_token' ? credentials?.id_token : credentials?.access_token;
          if (tokenPlacement == 'header' && tokenValue) {
            request.headers['Authorization'] = `${tokenHeaderPrefix} ${tokenValue}`.trim();
          } else if (tokenValue) {
            try {
              const url = new URL(request.url);
              url.searchParams.set(tokenQueryKey, tokenValue);
              request.url = url.toString();
            } catch (error) { }
          }
        }
        break;
      case 'implicit':
        interpolateVars(requestCopy, envVars, runtimeVariables, processEnvVars, promptVariables);
        ({ credentials, url: oauth2Url, credentialsId, debugInfo } = await getOAuth2TokenUsingImplicitGrant({ request: requestCopy, collectionUid }));
        request.oauth2Credentials = { credentials, url: oauth2Url, collectionUid, credentialsId, debugInfo, folderUid: request.oauth2Credentials?.folderUid };
        {
          const tokenValue = tokenSource === 'id_token' ? credentials?.id_token : credentials?.access_token;
          if (tokenPlacement == 'header' && tokenValue) {
            request.headers['Authorization'] = `${tokenHeaderPrefix} ${tokenValue}`.trim();
          } else if (tokenValue) {
            try {
              const url = new URL(request.url);
              url.searchParams.set(tokenQueryKey, tokenValue);
              request.url = url.toString();
            } catch (error) { }
          }
        }
        break;
      case 'client_credentials':
        interpolateVars(requestCopy, envVars, runtimeVariables, processEnvVars, promptVariables);
        ({ credentials, url: oauth2Url, credentialsId, debugInfo } = await getOAuth2TokenUsingClientCredentials({ request: requestCopy, collectionUid, certsAndProxyConfigForTokenUrl, certsAndProxyConfigForRefreshUrl }));
        request.oauth2Credentials = { credentials, url: oauth2Url, collectionUid, credentialsId, debugInfo, folderUid: request.oauth2Credentials?.folderUid };
        {
          const tokenValue = tokenSource === 'id_token' ? credentials?.id_token : credentials?.access_token;
          if (tokenPlacement == 'header' && tokenValue) {
            request.headers['Authorization'] = `${tokenHeaderPrefix} ${tokenValue}`.trim();
          } else if (tokenValue) {
            try {
              const url = new URL(request.url);
              url.searchParams.set(tokenQueryKey, tokenValue);
              request.url = url.toString();
            } catch (error) { }
          }
        }
        break;
      case 'password':
        interpolateVars(requestCopy, envVars, runtimeVariables, processEnvVars, promptVariables);
        ({ credentials, url: oauth2Url, credentialsId, debugInfo } = await getOAuth2TokenUsingPasswordCredentials({ request: requestCopy, collectionUid, certsAndProxyConfigForTokenUrl, certsAndProxyConfigForRefreshUrl }));
        request.oauth2Credentials = { credentials, url: oauth2Url, collectionUid, credentialsId, debugInfo, folderUid: request.oauth2Credentials?.folderUid };
        {
          const tokenValue = tokenSource === 'id_token' ? credentials?.id_token : credentials?.access_token;
          if (tokenPlacement == 'header' && tokenValue) {
            request.headers['Authorization'] = `${tokenHeaderPrefix} ${tokenValue}`.trim();
          } else if (tokenValue) {
            try {
              const url = new URL(request.url);
              url.searchParams.set(tokenQueryKey, tokenValue);
              request.url = url.toString();
            } catch (error) { }
          }
        }
        break;
    }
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

  // Get timeout from request settings, fallback to global preference
  const resolvedSettings = resolveInheritedSettings(request.settings || {});
  request.timeout = resolvedSettings.timeout;

  // add cookies to request
  if (preferencesUtil.shouldSendCookies()) {
    const cookieString = getCookieStringForUrl(request.url);
    if (cookieString && typeof cookieString === 'string' && cookieString.length) {
      const existingCookieHeaderName = Object.keys(request.headers).find(
        (name) => name.toLowerCase() === 'cookie'
      );
      const existingCookieString = existingCookieHeaderName ? request.headers[existingCookieHeaderName] : '';

      // Helper function to parse cookies into an object
      const parseCookies = (str) => str.split(';').reduce((cookies, cookie) => {
        const [name, ...rest] = cookie.split('=');
        if (name && name.trim()) {
          cookies[name.trim()] = rest.join('=').trim();
        }
        return cookies;
      }, {});

      const mergedCookies = {
        ...parseCookies(existingCookieString),
        ...parseCookies(cookieString)
      };

      const combinedCookieString = Object.entries(mergedCookies)
        .map(([name, value]) => `${name}=${value}`)
        .join('; ');

      request.headers[existingCookieHeaderName || 'Cookie'] = combinedCookieString;
    }
  }

  // Add API key to the URL
  if (request.apiKeyAuthValueForQueryParams && request.apiKeyAuthValueForQueryParams.placement === 'queryparams') {
    const urlObj = new URL(request.url);

    // Interpolate key and value as they can be variables before adding to the URL.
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

const fetchGqlSchemaHandler = async (event, endpoint, environment, _request, collection) => {
  try {
    const requestTreePath = getTreePathFromCollectionToItem(collection, _request);
    // Create a clone of the request to avoid mutating the original
    const resolvedRequest = cloneDeep(_request);
    // mergeVars modifies the request in place, but we'll assign it to ensure consistency
    mergeVars(collection, resolvedRequest, requestTreePath);
    const envVars = getEnvVars(environment);

    const globalEnvironmentVars = collection.globalEnvironmentVariables;
    const folderVars = resolvedRequest.folderVariables;
    const requestVariables = resolvedRequest.requestVariables;
    const collectionVariables = resolvedRequest.collectionVariables;
    const runtimeVars = collection.runtimeVariables;

    // Precedence: runtimeVars > requestVariables > folderVars > envVars > collectionVariables > globalEnvironmentVars
    const processEnvVars = getProcessEnvVars(collection.uid);
    const resolvedVars = merge(
      {},
      globalEnvironmentVars,
      collectionVariables,
      envVars,
      folderVars,
      requestVariables,
      runtimeVars,
      {
        process: {
          env: {
            ...processEnvVars
          }
        }
      }
    );

    const collectionRoot = collection?.draft?.root || collection?.root || {};
    const request = prepareGqlIntrospectionRequest(endpoint, resolvedVars, _request, collectionRoot);

    // Get timeout from request settings, resolve inheritance if needed
    const resolvedSettings = resolveInheritedSettings(request.settings || {});
    request.timeout = resolvedSettings.timeout;

    if (!preferencesUtil.shouldVerifyTls()) {
      request.httpsAgent = new https.Agent({
        rejectUnauthorized: false
      });
    }

    const collectionPath = collection.pathname;

    const axiosInstance = await configureRequest(
      collection.uid,
      collection,
      request,
      envVars,
      collection.runtimeVariables,
      processEnvVars,
      collectionPath,
      collection.globalEnvironmentVariables
    );

    const response = await axiosInstance(refreshExplicitHeaderNames(request));

    return {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers,
      data: response.data
    };
  } catch (error) {
    if (error.response) {
      return {
        status: error.response.status,
        statusText: error.response.statusText,
        headers: error.response.headers,
        data: error.response.data
      };
    }

    return Promise.reject(error);
  }
};

const registerNetworkIpc = (mainWindow) => {
  const onConsoleLog = (type, args) => {
    console[type](...args);

    mainWindow.webContents.send('main:console-log', {
      type,
      args
    });
  };

  const { sendRunnerRequestSent, sendRunnerResponseReceived } = createRunnerLogEmitters(mainWindow);

  const logRequestSent = async ({ requestUid, item, workspaceUid, collectionUid, request, collectionEnvironment, globalEnvironment, createdAt }) => {
    // Opened before the first await, so the response can be stored without waiting for the request.
    try {
      const views = ['timeline', 'network'];
      const opened = requestLogs.open({
        requestUid,
        itemType: item.type,
        request,
        views,
        workspaceUid,
        collectionUid,
        itemUid: item.uid || requestUid,
        collectionEnvironment,
        globalEnvironment,
        createdAt
      });
      if (!opened) return;
    } catch (error) {
      console.error('[request] failed to open the request log', requestUid, error);
      return;
    }
    notifyIfStored(mainWindow, await requestLogs.storeRequest(requestUid, request), { requestUid });
  };

  const logResponseReceived = async ({ requestUid, response, disableParsingResponseJson }) => {
    notifyIfStored(mainWindow, await requestLogs.storeResponse(requestUid, response, { disableParsingResponseJson }), { requestUid });
  };

  const logResults = (requestUid, results) => {
    notifyIfStored(mainWindow, requestLogs.storeResults(requestUid, results), { requestUid });
  };

  const notifyScriptExecution = ({
    channel, // 'main:run-request-event' | 'main:run-folder-event'
    basePayload, // request-level or runner-level identifiers
    scriptType, // 'pre-request' | 'post-response' | 'test'
    error, // optional Error
    collectionPath, // optional path to the collection root
    scriptMetadata // optional metadata for line mapping
  }) => {
    const errorContext = error ? formatErrorWithContextV2(error, scriptType, scriptMetadata, collectionPath) : null;

    mainWindow.webContents.send(channel, {
      type: `${scriptType}-script-execution`,
      ...basePayload,
      errorMessage: error ? (error.message || `An error occurred in ${scriptType.replace('-', ' ')} script`) : null,
      errorContext
    });
  };

  const appendScriptErrorResult = (scriptType, scriptResult, error) => {
    if (!error) {
      return scriptResult;
    }

    const descriptionMap = {
      'test': 'Test Script Error',
      'post-response': 'Post-Response Script Error',
      'pre-request': 'Pre-Request Script Error'
    };

    const messageMap = {
      'test': 'An error occurred while executing the test script.',
      'post-response': 'An error occurred while executing the post-response script.',
      'pre-request': 'An error occurred while executing the pre-request script.'
    };

    const results = [
      ...(scriptResult?.results || []),
      {
        status: 'fail',
        description: descriptionMap[scriptType] || 'Script Error',
        error: error.message || messageMap[scriptType] || 'An error occurred while executing the script.',
        isScriptError: true
      }
    ];

    return {
      ...(scriptResult || {}),
      results
    };
  };

  const sendVariableUpdates = (result, { collectionUid, requestUid, collection }) => {
    if (result.runtimeVariables) {
      mainWindow.webContents.send('main:runtime-variables-update', {
        runtimeVariables: result.runtimeVariables,
        requestUid,
        collectionUid
      });
    }

    if (result.envVariables) {
      mainWindow.webContents.send('main:script-environment-update', {
        envVariables: result.envVariables,
        requestUid,
        collectionUid
      });
    }

    if (result.globalEnvironmentVariables) {
      mainWindow.webContents.send('main:global-environment-variables-update', {
        globalEnvironmentVariables: result.globalEnvironmentVariables,
        requestUid,
        collectionUid
      });
      collection.globalEnvironmentVariables = result.globalEnvironmentVariables;
    }

    if (result.collectionVariables) {
      mainWindow.webContents.send('main:collection-variables-update', {
        collectionVariables: result.collectionVariables,
        requestUid,
        collectionUid
      });
      applyCollectionVarsToCollectionRoot(collection, result.collectionVariables);
    }
  };

  const resetOauth2Credentials = ({ oauth2CredentialsToReset, request, collectionUid }) => {
    if (!oauth2CredentialsToReset?.length) return;
    for (const credentialId of oauth2CredentialsToReset) {
      clearOauth2CredentialsByCredentialsId({ collectionUid, credentialsId: credentialId });
      if (request?.oauth2Credentials?.credentialsId === credentialId) {
        request.oauth2Credentials = null;
      }
      const prefix = `$oauth2.${credentialId}.`;
      if (request.oauth2CredentialVariables) {
        for (const key of Object.keys(request.oauth2CredentialVariables)) {
          if (key.startsWith(prefix)) {
            delete request.oauth2CredentialVariables[key];
          }
        }
      }
      mainWindow.webContents.send('main:credentials-clear', { collectionUid, credentialsId: credentialId });
    }
  };

  const prepareRequestAfterScript = (request, envVars, runtimeVariables, processEnvVars, promptVariables, collectionPath) => {
    // interpolate variables inside request
    interpolateVars(request, envVars, runtimeVariables, processEnvVars, promptVariables);

    if (!hasExplicitScheme(request.url)) {
      // The scheme must be present before encoding. Without a `://`, encodeUrl
      // treats a `host:port` authority as a path segment and percent-encodes the
      // port colon (localhost:6000 → localhost%3A6000), which then resolves to a
      // bogus host once configureRequest prepends http://.
      request.url = `http://${request.url}`;
    }

    if (request.settings?.encodeUrl) {
      request.url = encodeUrl(request.url);
    }

    // if this is a graphql request, parse the variables, only after interpolation
    // https://github.com/usebruno/bruno/issues/884
    if (request.mode === 'graphql' && typeof request.data?.variables === 'string') {
      try {
        request.data.variables = JSON.parse(request.data.variables);
      } catch (err) {
        throw new Error(`Failed to parse GraphQL variables: ${err.message}`);
      }
    }

    // stringify the request url encoded params
    const contentTypeHeader = Object.keys(request.headers).find((name) => name.toLowerCase() === 'content-type');

    const contentType = contentTypeHeader ? request.headers[contentTypeHeader] : '';
    const mediaType = getMediaType(contentType);

    if (mediaType === 'application/x-www-form-urlencoded') {
      if (Array.isArray(request.data)) {
        request.data = buildFormUrlEncodedPayload(request.data);
      } else if (typeof request.data !== 'string' && !isBinaryRequestBody(request.data)) {
        request.data = qs.stringify(request.data, { arrayFormat: 'repeat' });
      }
      // string and file (Buffer/stream) bodies are sent as-is (assumed already encoded)
    }

    if (mediaType.startsWith('multipart/')) {
      if (typeof request.data !== 'string' && !isFormData(request.data) && !isBinaryRequestBody(request.data)) {
        request._originalMultipartData = request.data;
        request.collectionPath = collectionPath;
        const existingBoundary = extractBoundaryFromContentType(contentType);
        let form = createFormData(request.data, collectionPath, existingBoundary);
        request.data = form;
        if (contentType !== 'multipart/form-data') {
          // Patch: Axios leverages getHeaders method to get the headers so FormData should be monkey patched
          const formHeaders = form.getHeaders();
          if (existingBoundary) {
            formHeaders['content-type'] = contentType;
          } else {
            formHeaders['content-type'] = `${contentType}; boundary=${form.getBoundary()}`;
          }
          form.getHeaders = function () {
            return formHeaders;
          };
        }

        extend(request.headers, form.getHeaders());
      }
    }
  };

  const runPreRequest = async (
    request,
    requestUid,
    envVars,
    collectionPath,
    collection,
    collectionUid,
    runtimeVariables,
    processEnvVars,
    scriptingConfig,
    runRequestByItemPathname
  ) => {
    // run pre-request script
    let scriptResult;
    const { promptVariables = {}, name: collectionName } = collection;

    const requestScript = get(request, 'script.req');
    if (requestScript?.length) {
      const scriptRuntime = new ScriptRuntime({ runtime: scriptingConfig?.runtime });
      scriptResult = await scriptRuntime.runRequestScript(
        requestScript,
        request,
        envVars,
        runtimeVariables,
        collectionPath,
        onConsoleLog,
        processEnvVars,
        scriptingConfig,
        runRequestByItemPathname,
        collectionName
      );

      sendVariableUpdates(scriptResult, { collectionUid, requestUid, collection });
      resetOauth2Credentials({ oauth2CredentialsToReset: scriptResult.oauth2CredentialsToReset, request, collectionUid });

      const domainsWithCookies = await getDomainsWithCookies();
      mainWindow.webContents.send('main:cookies-update', safeParseJSON(safeStringifyJSON(domainsWithCookies)));
    }

    try {
      prepareRequestAfterScript(request, envVars, runtimeVariables, processEnvVars, promptVariables, collectionPath);
    } catch (err) {
      // Keep the script result so callers can still report its test results and honor runner signals
      // such as stopExecution(). Non-enumerable so it never shows up when the error is logged or serialized,
      // since the result holds variable values (including secrets).
      if (scriptResult) {
        Object.defineProperty(err, 'scriptResult', { value: scriptResult, enumerable: false, configurable: true });
      }
      throw err;
    }

    return scriptResult;
  };

  const runPostResponse = async (
    request,
    response,
    requestUid,
    envVars,
    collectionPath,
    collection,
    collectionUid,
    runtimeVariables,
    processEnvVars,
    scriptingConfig,
    runRequestByItemPathname
  ) => {
    applySentHeadersToRequest(request, response);
    // run post-response vars
    const postResponseVars = get(request, 'vars.res', []);
    if (postResponseVars?.length) {
      const varsRuntime = new VarsRuntime({ runtime: scriptingConfig?.runtime });
      const result = varsRuntime.runPostResponseVars(
        postResponseVars,
        request,
        response,
        envVars,
        runtimeVariables,
        collectionPath,
        processEnvVars
      );

      if (result) {
        sendVariableUpdates(result, { collectionUid, requestUid, collection });
      }

      if (result?.error) {
        mainWindow.webContents.send('main:display-error', result.error);
      }
    }

    return runPostResponseScript(
      request,
      response,
      requestUid,
      envVars,
      collectionPath,
      collection,
      collectionUid,
      runtimeVariables,
      processEnvVars,
      scriptingConfig,
      runRequestByItemPathname
    );
  };

  const runPostResponseScript = async (
    request,
    response,
    requestUid,
    envVars,
    collectionPath,
    collection,
    collectionUid,
    runtimeVariables,
    processEnvVars,
    scriptingConfig,
    runRequestByItemPathname
  ) => {
    const responseScript = get(request, 'script.res');
    let scriptResult;
    const collectionName = collection?.name;
    if (responseScript?.length) {
      const scriptRuntime = new ScriptRuntime({ runtime: scriptingConfig?.runtime });
      scriptResult = await scriptRuntime.runResponseScript(
        responseScript,
        request,
        response,
        envVars,
        runtimeVariables,
        collectionPath,
        onConsoleLog,
        processEnvVars,
        scriptingConfig,
        runRequestByItemPathname,
        collectionName
      );

      sendVariableUpdates(scriptResult, { collectionUid, requestUid, collection });
      resetOauth2Credentials({ oauth2CredentialsToReset: scriptResult.oauth2CredentialsToReset, request, collectionUid });

      const domainsWithCookiesPost = await getDomainsWithCookies();
      mainWindow.webContents.send('main:cookies-update', safeParseJSON(safeStringifyJSON(domainsWithCookiesPost)));
    }
    return scriptResult;
  };

  const runRequest = async ({ item, collection, environment = null, workspaceUid, envVars, processEnvVars, runtimeVariables, runInBackground = false, callerBru = null, parentExecutionMode = null, parentRunnerEventData = null, parentRequestUid = null, parentUnresolvedVariables = null, reusedResponse = null }) => {
    const collectionUid = collection.uid;
    const collectionPath = collection.pathname;
    const cancelTokenUid = uuid();
    // Nested bru.runRequest() invocations have no item.requestUid; inherit the parent's
    // so script-driven variable updates aren't dropped by the renderer's requestUid gate.
    const requestUid = item.requestUid || parentRequestUid || uuid();
    const requestLogUid = parentRequestUid && !item.requestUid ? uuid() : requestUid;
    let unresolvedVariables = null;

    const logRequestFinished = (response, { disableParsingResponseJson = false } = {}) => {
      if (runInBackground || reusedResponse) return; // a script re-run sends nothing
      const { method, url } = (item.draft || item).request || {};
      const requestFromItem = { method, url, headers: {} };
      // Opens the log for a request that failed before it was sent. If it was sent, the log is already
      // open and insert_request_log's ON CONFLICT (request_uid) DO NOTHING keeps the first one.
      logRequestSent({ requestUid: requestLogUid, item, workspaceUid, collectionUid, request: requestFromItem, collectionEnvironment: environment, globalEnvironment: collection.globalEnvironment, createdAt: Date.now() });
      const storedResponse = omit(response, ['requestSent', 'cancelTokenUid', 'stream', 'sseChunks']);
      logResponseReceived({ requestUid: requestLogUid, response: storedResponse, disableParsingResponseJson });
    };
    const runRequestByItemPathname = async (relativeItemPathname, callerBru) => {
      return new Promise(async (resolve, reject) => {
        const format = getCollectionFormat(collection.pathname);
        let itemPathname = path.join(collection.pathname, relativeItemPathname);
        if (itemPathname && !hasRequestExtension(itemPathname, format)) {
          itemPathname = `${itemPathname}.${format}`;
        }
        const _item = cloneDeep(findItemInCollectionByPathname(collection, itemPathname));
        if (_item) {
          // WS/gRPC items live on separate IPC channels and can't be driven via
          // the HTTP runRequest. Record a Skipped row so the user sees feedback.
          if (_item.type === 'ws-request' || _item.type === 'grpc-request') {
            const protocolLabel = _item.type === 'ws-request' ? 'WebSocket' : 'gRPC';
            const startedAt = Date.now();
            callerBru?._recordScriptedRequest?.({
              source: 'runRequest',
              request: {
                method: (_item.request?.method || 'GET').toString().toUpperCase(),
                url: _item.request?.url,
                headers: {},
                data: null
              },
              response: {
                statusCode: null,
                statusText: 'Skipped',
                headers: {},
                data: null,
                dataBuffer: '',
                size: 0,
                duration: 0
              },
              error: null,
              startedAt,
              completedAt: startedAt
            });
            resolve({
              status: 'skipped',
              statusText: `bru.runRequest does not support ${protocolLabel} requests`,
              headers: {},
              data: null,
              duration: 0,
              size: 0
            });
            return;
          }

          const startedAt = Date.now();
          let res, err;
          try {
            res = await runRequest({ item: _item, collection, workspaceUid, envVars, processEnvVars, runtimeVariables, runInBackground: true, callerBru, parentExecutionMode, parentRunnerEventData, parentRequestUid: requestUid, parentUnresolvedVariables: unresolvedVariables });
          } catch (e) {
            err = e;
          }
          const completedAt = Date.now();
          const sent = res?.requestSent || {};
          // Cancel/network-error early-returns don't include requestSent; fall back
          const fallbackRequest = _item.request || {};
          callerBru?._recordScriptedRequest?.({
            source: 'runRequest',
            ...buildScriptedEntry({
              request: {
                method: sent.method || fallbackRequest.method,
                url: sent.url || res?.url || fallbackRequest.url,
                headers: sent.headers,
                data: sent.data
              },
              response: res
                ? {
                    status: res.status,
                    statusText: res.statusText,
                    headers: res.headers,
                    data: res.data,
                    dataBuffer: res.dataBuffer,
                    size: res.size,
                    duration: res.duration,
                    timeline: res.timeline
                  }
                : null,
              error: err || (res?.error ? { message: res.error } : null),
              startedAt,
              completedAt
            })
          });
          if (err) {
            reject(err);
            return;
          }
          resolve(res);
          return;
        }
        reject(`bru.runRequest: invalid request path - ${itemPathname}`);
      });
    };

    const emitScriptedRequestEvents = (phase, scriptResult) => {
      const entries = scriptResult?.scriptedRequestEntries || [];
      if (runInBackground) {
        if (callerBru) {
          entries.forEach((entry) => callerBru._recordScriptedRequest?.(entry));
        }
        return;
      }
      entries.forEach((entry) => {
        mainWindow.webContents.send('main:run-request-event', {
          type: 'scripted-request',
          collectionUid,
          itemUid: item.uid,
          requestUid,
          phase,
          source: entry.source,
          scope: entry.scope || null,
          timestamp: entry.startedAt,
          data: { request: entry.request, response: entry.response, error: entry.error }
        });
      });
    };

    !runInBackground && !reusedResponse && mainWindow.webContents.send('main:run-request-event', {
      type: 'request-queued',
      requestUid,
      collectionUid,
      itemUid: item.uid,
      cancelTokenUid
    });

    const abortController = new AbortController();
    let request;
    try {
      request = await prepareRequest(item, collection, abortController);
    } catch (error) {
      logRequestFinished({ error: error.message || ERROR_OCCURRED_WHILE_EXECUTING_REQUEST });
      throw error;
    }
    if (!runInBackground || parentUnresolvedVariables) {
      unresolvedVariables = trackUnresolvedVariables(request, parentUnresolvedVariables);
    }

    let reportedUnresolvedCount = 0;
    const reportUnresolvedVariables = () => {
      if (runInBackground || unresolvedVariables.size === reportedUnresolvedCount) return;

      reportedUnresolvedCount = unresolvedVariables.size;
      mainWindow.webContents.send('main:run-request-event', {
        type: 'unresolved-variables',
        unresolvedVariables: [...unresolvedVariables],
        itemUid: item.uid,
        requestUid,
        collectionUid
      });
    };

    // Every good boy deserves a response.
    if (request.method && request.method.toUpperCase() === 'WOOF') {
      return easterEggResponse(request);
    }

    request.__bruno__executionMode = 'standalone';
    request.responseType = 'stream';
    // flag to see if the stream needs to be handled as an actual stream or
    // is it just a data stream from axios
    let isResponseStream = false;
    let requestSent;
    const brunoConfig = getBrunoConfig(collectionUid, collection);
    const scriptingConfig = get(brunoConfig, 'scripts', {});
    scriptingConfig.runtime = getJsSandboxRuntime(collection);
    scriptingConfig.cacheModules = false;

    // Reports the post-response outcome (variables, tests, script errors) to the renderer.
    // `scriptOnly` skips post-response vars so a re-run only executes the script.
    const runPostResponseAndReport = async (response, { scriptOnly = false } = {}) => {
      const runPostResponseFn = scriptOnly ? runPostResponseScript : runPostResponse;
      let postResponseScriptResult = null;
      let postResponseError = null;
      try {
        postResponseScriptResult = await runPostResponseFn(request,
          response,
          requestUid,
          envVars,
          collectionPath,
          collection,
          collectionUid,
          runtimeVariables,
          processEnvVars,
          scriptingConfig,
          runRequestByItemPathname);
      } catch (error) {
        console.error('Post-response script error:', error);
        postResponseError = error;
      }

      // Extract partial results from error if available
      // This preserves any test() calls that passed before the script errored
      // (e.g., if 2 tests pass then script throws, we still want to show those 2 passing tests)
      if (postResponseError?.partialResults) {
        postResponseScriptResult = postResponseError.partialResults;
        // Forward any variable mutations the script made before throwing.
        sendVariableUpdates(postResponseScriptResult, { collectionUid, requestUid, collection });
      }

      emitScriptedRequestEvents('post-response', postResponseScriptResult);

      postResponseScriptResult = appendScriptErrorResult('post-response', postResponseScriptResult, postResponseError);

      if (postResponseScriptResult?.results) {
        mainWindow.webContents.send('main:run-request-event', {
          type: 'test-results-post-response',
          results: postResponseScriptResult.results,
          itemUid: item.uid,
          requestUid,
          collectionUid
        });
      }

      !runInBackground && notifyScriptExecution({
        channel: 'main:run-request-event',
        basePayload: { requestUid, collectionUid, itemUid: item.uid },
        scriptType: 'post-response',
        error: postResponseError,
        itemPathname: item.pathname,
        collectionPath,
        scriptMetadata: request.script?.resMetadata
      });
    };

    try {
      request.signal = abortController.signal;
      saveCancelToken(cancelTokenUid, abortController);

      // Build certsAndProxyConfig for bru.sendRequest
      const certsAndProxyConfig = await buildCertsAndProxyConfig({
        collectionUid,
        collection,
        collectionPath,
        envVars,
        runtimeVariables,
        processEnvVars,
        request
      });

      // Add certsAndProxyConfig to request object for bru.sendRequest
      request.certsAndProxyConfig = certsAndProxyConfig;

      if (reusedResponse) {
        // Only the post-response script runs, against the response of an earlier run: the request is
        // not sent again and the pre-request pipeline is skipped.
        applyRequestSent(request, item.requestSent);
        await runPostResponseAndReport(
          buildScriptResponse(reusedResponse, request.__brunoDisableParsingResponseJson),
          { scriptOnly: true }
        );
        deleteCancelToken(cancelTokenUid);
        return {};
      }

      let preRequestScriptResult = null;
      let preRequestError = null;
      try {
        preRequestScriptResult = await runPreRequest(
          request,
          requestUid,
          envVars,
          collectionPath,
          collection,
          collectionUid,
          runtimeVariables,
          processEnvVars,
          scriptingConfig,
          runRequestByItemPathname
        );
      } catch (error) {
        preRequestError = error;
      }

      if (preRequestError?.partialResults) {
        preRequestScriptResult = preRequestError.partialResults;
        // Forward any variable mutations the script made before throwing so the UI
        // and disk stay in sync with the partial test results we're about to render.
        sendVariableUpdates(preRequestScriptResult, { collectionUid, requestUid, collection });
      } else if (preRequestError?.scriptResult) {
        // The script finished but preparing the request failed afterwards
        preRequestScriptResult = preRequestError.scriptResult;
      }

      emitScriptedRequestEvents('pre-request', preRequestScriptResult);

      preRequestScriptResult = appendScriptErrorResult('pre-request', preRequestScriptResult, preRequestError);

      if (preRequestScriptResult?.results) {
        mainWindow.webContents.send('main:run-request-event', {
          type: 'test-results-pre-request',
          results: preRequestScriptResult.results,
          itemUid: item.uid,
          requestUid,
          collectionUid
        });
      }

      !runInBackground && notifyScriptExecution({
        channel: 'main:run-request-event',
        basePayload: { requestUid, collectionUid, itemUid: item.uid },
        scriptType: 'pre-request',
        error: preRequestError,
        collectionPath,
        scriptMetadata: request.script?.reqMetadata
      });

      if (preRequestError) {
        logRequestFinished({ error: preRequestError.message || ERROR_OCCURRED_WHILE_EXECUTING_REQUEST });
        return Promise.reject(preRequestError);
      }

      const axiosInstance = await configureRequest(
        collectionUid,
        collection,
        request,
        envVars,
        runtimeVariables,
        processEnvVars,
        collectionPath,
        collection.globalEnvironmentVariables
      );

      const { data: requestData, dataBuffer: requestDataBuffer } = parseDataFromRequest(request);

      // Remove false Content-Type header (used to stop axios from auto-setting it); no Content-Type was actually set or sent.
      const headersSent = { ...request.headers };
      Object.keys(headersSent).forEach((key) => {
        if (key.toLowerCase() === 'content-type' && headersSent[key] === false) {
          delete headersSent[key];
        }
      });

      requestSent = {
        url: request.url,
        method: request.method,
        headers: headersSent,
        data: requestData,
        dataBuffer: requestDataBuffer,
        timestamp: Date.now()
      };

      if (!runInBackground) {
        logRequestSent({ requestUid: requestLogUid, item, workspaceUid, collectionUid, request: requestSent, collectionEnvironment: environment, globalEnvironment: collection.globalEnvironment, createdAt: Date.now() });
      }

      !runInBackground && mainWindow.webContents.send('main:run-request-event', {
        type: 'request-sent',
        requestSent,
        collectionUid,
        itemUid: item.uid,
        requestUid,
        cancelTokenUid
      });

      if (request.oauth2Credentials?.credentials && request.oauth2Credentials?.credentialsId) {
        mainWindow.webContents.send('main:credentials-update', {
          credentials: request?.oauth2Credentials?.credentials,
          url: request?.oauth2Credentials?.url,
          collectionUid,
          credentialsId: request?.oauth2Credentials?.credentialsId,
          ...(request?.oauth2Credentials?.folderUid ? { folderUid: request.oauth2Credentials.folderUid } : { itemUid: item.uid }),
          requestUid: requestLogUid,
          debugInfo: request?.oauth2Credentials?.debugInfo,
          // When invoked via bru.runRequest from inside the Runner, route the oauth2 timeline
          // entry onto the outer runner item instead of leaking into collection.timeline.
          ...(parentExecutionMode === 'runner' ? { executionMode: 'runner' } : {})
        });

        if (parentExecutionMode === 'runner' && parentRunnerEventData && request.oauth2Credentials.debugInfo) {
          mainWindow.webContents.send('main:run-folder-event', {
            type: 'oauth2-debug',
            ...parentRunnerEventData,
            url: request.oauth2Credentials.url,
            credentialsId: request.oauth2Credentials.credentialsId,
            debugInfo: request.oauth2Credentials.debugInfo
          });
        }

        const { credentialsId, credentials } = request.oauth2Credentials;
        request.oauth2CredentialVariables = request.oauth2CredentialVariables || {};
        Object.entries(credentials).forEach(([key, value]) => {
          request.oauth2CredentialVariables[`$oauth2.${credentialsId}.${key}`] = value;
        });
      }

      let response, responseTime, axiosDataStream;
      const sseChunks = [];
      reportUnresolvedVariables();
      try {
        /** @type {import('axios').AxiosResponse} */
        response = await axiosInstance(refreshExplicitHeaderNames(request));
        isResponseStream = hasStreamHeaders(response.headers);

        if (!isResponseStream) {
          response.data = await promisifyStream(response.data);
          completeOpenHop(response.config);
        }
        responseTime = measureResponseTime(response.config.metadata);
      } catch (error) {
        deleteCancelToken(cancelTokenUid);

        // if it's a cancel request, don't continue
        if (axios.isCancel(error)) {
          // we are not rejecting the promise here and instead returning a response object with `error` which is handled in the `send-http-request` invocation
          // timeline prop won't be accessible in the usual way in the renderer process if we reject the promise
          const cancelledResponse = {
            statusText: 'REQUEST_CANCELLED',
            isCancel: true,
            error: 'REQUEST_CANCELLED',
            timeline: error.timeline
          };
          logRequestFinished(cancelledResponse);
          return cancelledResponse;
        }
        if (error?.response) {
          response = error.response;
          isResponseStream = hasStreamHeaders(response.headers);
          if (!isResponseStream) {
            response.data = await promisifyStream(response.data);
            completeOpenHop(response.config);
          }
          responseTime = measureResponseTime(response.config.metadata);
        } else {
          await executeRequestOnFailHandler(request, error, (onFailScriptResult) => {
            sendVariableUpdates(onFailScriptResult, { collectionUid, requestUid, collection });
          });

          // if it's not a network error, don't continue
          // we are not rejecting the promise here and instead returning a response object with `error` which is handled in the `send-http-request` invocation
          // timeline prop won't be accessible in the usual way in the renderer process if we reject the promise
          const failedResponse = {
            statusText: error.statusText,
            error: error.message || ERROR_OCCURRED_WHILE_EXECUTING_REQUEST,
            httpVersionError: getHttpVersionError(request.__brunoHttpVersion, error),
            timeline: error.timeline
          };
          logRequestFinished(failedResponse);
          return failedResponse;
        }
      }

      // Continue with the rest of the request lifecycle - post response vars, script, assertions, tests
      if (isResponseStream) {
        axiosDataStream = response.data;
      }

      const { data, dataBuffer } = isResponseStream
        ? { data: '', dataBuffer: Buffer.alloc(0) }
        : parseDataFromResponse(response, request.__brunoDisableParsingResponseJson);
      response.data = data;
      response.dataBuffer = dataBuffer;
      // A post-response script can replace response.dataBuffer (res.setBody()) or edit it in place
      // (res.getDataBuffer()); keep a copy of the bytes that were received so a later re-run starts
      // from the real response
      const receivedDataBuffer = Buffer.from(response.dataBuffer);

      response.responseTime = responseTime;

      // save cookies
      if (preferencesUtil.shouldStoreCookies()) {
        saveCookies(request.url, response.headers);
      }

      // send domain cookies to renderer
      const domainsWithCookies = await getDomainsWithCookies();

      mainWindow.webContents.send('main:cookies-update', safeParseJSON(safeStringifyJSON(domainsWithCookies)));
      cookiesStore.saveCookieJar();

      const runPostScripts = async () => {
        await runPostResponseAndReport(response);

        // run assertions
        const assertions = get(request, 'assertions');
        if (assertions) {
          const assertRuntime = new AssertRuntime({ runtime: scriptingConfig?.runtime });
          const results = assertRuntime.runAssertions(assertions,
            request,
            response,
            envVars,
            runtimeVariables,
            processEnvVars);

          !runInBackground && logResults(requestLogUid, { assertions: results });
          !runInBackground && mainWindow.webContents.send('main:run-request-event', {
            type: 'assertion-results',
            results: results,
            itemUid: item.uid,
            requestUid,
            collectionUid
          });
        }

        const testFile = get(request, 'tests');
        const collectionName = collection?.name;
        if (typeof testFile === 'string') {
          const testRuntime = new TestRuntime({ runtime: scriptingConfig?.runtime });
          let testResults = null;
          let testError = null;

          try {
            testResults = await testRuntime.runTests(testFile,
              request,
              response,
              envVars,
              runtimeVariables,
              collectionPath,
              onConsoleLog,
              processEnvVars,
              scriptingConfig,
              runRequestByItemPathname,
              collectionName);
          } catch (error) {
            testError = error;

            if (error.partialResults) {
              testResults = error.partialResults;
            } else {
              testResults = {
                request,
                envVariables: envVars,
                runtimeVariables,
                globalEnvironmentVariables: request?.globalEnvironmentVariables || {},
                results: [],
                nextRequestName: null
              };
            }
          }

          emitScriptedRequestEvents('tests', testResults);

          testResults = appendScriptErrorResult('test', testResults, testError);

          !runInBackground && logResults(requestLogUid, { tests: testResults.results });
          !runInBackground && mainWindow.webContents.send('main:run-request-event', {
            type: 'test-results',
            results: testResults.results,
            itemUid: item.uid,
            requestUid,
            collectionUid
          });

          sendVariableUpdates(testResults, { collectionUid, requestUid, collection });
          resetOauth2Credentials({ oauth2CredentialsToReset: testResults.oauth2CredentialsToReset, request, collectionUid });

          !runInBackground && notifyScriptExecution({
            channel: 'main:run-request-event',
            basePayload: { requestUid, collectionUid, itemUid: item.uid },
            scriptType: 'test',
            error: testError,
            itemPathname: item.pathname,
            collectionPath,
            scriptMetadata: request.testsMetadata
          });

          const domainsWithCookiesTest = await getDomainsWithCookies();
          mainWindow.webContents.send('main:cookies-update', safeParseJSON(safeStringifyJSON(domainsWithCookiesTest)));
          cookiesStore.saveCookieJar();
        }
      };
      if (isResponseStream) {
        axiosDataStream.on('close', () => {
          completeOpenHop(response.config);
          response.responseTime = measureResponseTime(response.config.metadata);
          try {
            const { data, dataBuffer } = buildResponseBodyFromStreamChunks(
              sseChunks,
              response.headers,
              request.__brunoDisableParsingResponseJson
            );
            response.data = data;
            response.dataBuffer = dataBuffer;
          } catch (error) {
            console.error('Error rebuilding response body from SSE chunks:', error);
          }
          logRequestFinished({
            status: response.status,
            statusText: response.statusText,
            headers: response.headers,
            data: response.data,
            dataBuffer: response.dataBuffer.toString('base64'),
            size: Buffer.byteLength(response.dataBuffer),
            duration: response.responseTime,
            url: response.request ? response.request.protocol + '//' + response.request.host + response.request.path : null,
            timeline: response.timeline
          }, { disableParsingResponseJson: Boolean(request.__brunoDisableParsingResponseJson) });
          runPostScripts()
            .finally(reportUnresolvedVariables)
            .catch((error) => {
              console.error('Error running post-response scripts for SSE stream:', error);
            });
        });
      } else {
        await runPostScripts();
      }

      const result = {
        status: response.status,
        statusText: response.statusText,
        httpVersion: response.httpVersion || response?.request?.res?.httpVersion || '1.1',
        headers: response.headers,
        data: response.data,
        stream: isResponseStream ? axiosDataStream : null,
        sseChunks: isResponseStream ? sseChunks : null,
        cancelTokenUid: cancelTokenUid,
        dataBuffer: response.dataBuffer.toString('base64'),
        receivedDataBuffer: response.dataBuffer.equals(receivedDataBuffer) ? undefined : receivedDataBuffer.toString('base64'),
        size: Buffer.byteLength(response.dataBuffer),
        duration: responseTime ?? 0,
        url: response.request ? response.request.protocol + '//' + response.request.host + response.request.path : null,
        timeline: response.timeline,
        requestSent
      };
      // A stream's response is stored once it closes and its body is rebuilt.
      if (!isResponseStream) {
        logRequestFinished(result, { disableParsingResponseJson: Boolean(request.__brunoDisableParsingResponseJson) });
      }
      return result;
    } catch (error) {
      deleteCancelToken(cancelTokenUid);
      // A failed authorization has no credentials for `main:credentials-update`, but the hops it made
      // before failing explain the failure, so they still reach the timeline.
      if (request.oauth2 && error?.debugInfo) {
        if (parentRunnerEventData) {
          mainWindow.webContents.send('main:run-folder-event', {
            type: 'oauth2-debug',
            ...parentRunnerEventData,
            debugInfo: error.debugInfo
          });
        } else {
          mainWindow.webContents.send('main:oauth2-authorization-failed', {
            collectionUid,
            folderUid: request.oauth2Credentials?.folderUid,
            itemUid: item.uid,
            timestamp: Date.now(),
            debugInfo: error.debugInfo
          });
        }
      }

      // we are not rejecting the promise here and instead returning a response object with `error` which is handled in the `send-http-request` invocation
      // timeline prop won't be accessible in the usual way in the renderer process if we reject the promise
      const errorResponse = {
        status: error?.status,
        error: error?.message || ERROR_OCCURRED_WHILE_EXECUTING_REQUEST,
        httpVersionError: getHttpVersionError(request.__brunoHttpVersion, error),
        timeline: error?.timeline,
        requestSent
      };
      logRequestFinished(errorResponse);
      return errorResponse;
    } finally {
      reportUnresolvedVariables();
    }
  };

  /**
   * Extract prompt variables from a request
   * Tries to respect the hierarchy of the variables and avoid unnecessary prompts as much as possible
   * Note: TO BE CALLED ONLY AFTER THE PREPARE REQUEST
   *
   * @param {*} request - request object built by prepareRequest
   * @returns {string[]} An array of extracted prompt variables
   */
  const extractPromptVariablesForRequest = async ({ request, collection, envVars: collectionEnvironmentVars, runtimeVariables, processEnvVars }) => {
    const { globalEnvironmentVariables, collectionVariables, folderVariables, requestVariables, ...requestObj } = request;

    const allVariables = {
      ...globalEnvironmentVariables,
      ...collectionEnvironmentVars,
      ...collectionVariables,
      ...folderVariables,
      ...requestVariables,
      ...runtimeVariables,
      process: {
        env: {
          ...processEnvVars
        }
      }
    };

    const { interpolationOptions, ...certsAndProxyConfig } = await getCertsAndProxyConfig({
      collectionUid: collection.uid,
      collection,
      request,
      envVars: collectionEnvironmentVars,
      runtimeVariables,
      processEnvVars,
      collectionPath: collection.pathname,
      globalEnvironmentVariables
    });

    const prompts = extractPromptVariables(requestObj);
    prompts.push(...extractPromptVariables(allVariables));
    prompts.push(...extractPromptVariables(certsAndProxyConfig));

    // return unique prompt variables
    return Array.from(new Set(prompts));
  };

  // handler for sending http request
  ipcMain.handle('send-http-request', async (event, item, collection, environment, runtimeVariables, workspaceUid) => {
    if (typeof workspaceUid !== 'string' || !workspaceUid) {
      return { error: 'A request needs a workspace' };
    }
    let seq = 0;
    const collectionUid = collection.uid;
    const envVars = getEnvVars(environment);
    const processEnvVars = getProcessEnvVars(collectionUid);
    const response = await runRequest({
      item,
      collection,
      environment,
      workspaceUid,
      envVars,
      processEnvVars,
      runtimeVariables,
      runInBackground: false
    });
    if (response.stream) {
      const stream = response.stream;
      response.stream = { running: response.status >= 200 && response.status < 300 };
      const sseEventParser = createSseEventParser();

      const sendStreamData = (events, dataBuffer) => {
        mainWindow.webContents.send('main:http-stream-new-data', {
          collectionUid,
          itemUid: item.uid,
          timestamp: Date.now(),
          dataBuffer,
          messages: events.map(({ event, data }) => {
            seq += 1;
            return { seq, event, message: data, dataBuffer: Buffer.from(data).toString('base64') };
          })
        });
      };

      stream.on('data', (newData) => {
        // Collect the raw chunk so runRequest can rebuild the full body on stream close.
        response.sseChunks?.push(newData);
        sendStreamData(sseEventParser.parse(newData), newData);
      });

      stream.on('close', () => {
        if (!cancelTokens[response.cancelTokenUid]) return;

        const lastEvents = sseEventParser.end();
        if (lastEvents.length) sendStreamData(lastEvents);

        mainWindow.webContents.send('main:http-stream-end', {
          collectionUid,
          itemUid: item.uid,
          seq: seq + 1,
          timestamp: Date.now()
        });

        deleteCancelToken(response.cancelTokenUid);
      });
    }
    return response;
  });

  // Re-runs the post-response script against the response the renderer already holds, without
  // sending the request again. Failures of the script itself are reported through the usual
  // run-request events; the returned `error` only covers a request that cannot be re-run.
  ipcMain.handle('renderer:run-post-response-script', async (event, item, collection, environment, runtimeVariables) => {
    const collectionUid = collection.uid;
    const envVars = getEnvVars(environment);
    const processEnvVars = getProcessEnvVars(collectionUid);
    const response = item.response;

    if (!['http-request', 'graphql-request'].includes(item.type) || !response || response.error || response.stream) {
      return { error: 'There is no completed response to run the post-response script against' };
    }

    const result = await runRequest({ item, collection, envVars, processEnvVars, runtimeVariables, runInBackground: false, reusedResponse: response });
    return { error: result.error };
  });

  ipcMain.handle('clear-oauth2-cache', async (event, uid, url, credentialsId) => {
    return new Promise((resolve, reject) => {
      try {
        const oauth2Store = new Oauth2Store();
        oauth2Store.clearSessionIdOfCollection({ collectionUid: uid, url, credentialsId });
        resolve();
      } catch (err) {
        reject(new Error('Could not clear oauth2 cache'));
      }
    });
  });

  ipcMain.handle('cancel-http-request', async (event, cancelTokenUid) => {
    return new Promise((resolve, reject) => {
      if (cancelTokenUid && cancelTokens[cancelTokenUid]) {
        const abortController = cancelTokens[cancelTokenUid];
        deleteCancelToken(cancelTokenUid);
        abortController.abort();
        resolve();
      } else {
        reject(new Error('cancel token not found'));
      }
    });
  });

  // handler for fetch-gql-schema
  ipcMain.handle('fetch-gql-schema', fetchGqlSchemaHandler);

  ipcMain.handle(
    'renderer:run-collection-folder', async (event, folder, collection, environment, runtimeVariables, recursive, delay, tags, selectedRequestUids, workspaceUid) => {
      if (typeof workspaceUid !== 'string' || !workspaceUid) {
        throw new Error('A run needs a workspace');
      }
      const collectionUid = collection.uid;
      const collectionPath = collection.pathname;
      const folderUid = folder ? folder.uid : null;
      const cancelTokenUid = uuid();
      const brunoConfig = getBrunoConfig(collectionUid, collection);
      const scriptingConfig = get(brunoConfig, 'scripts', {});
      scriptingConfig.runtime = getJsSandboxRuntime(collection);
      scriptingConfig.cacheModules = false;
      const envVars = getEnvVars(environment);
      const processEnvVars = getProcessEnvVars(collectionUid);
      let stopRunnerExecution = false;
      let currentAbortController;

      // Ends the run after bru.runner.stopExecution(); callers break out of the loop afterwards
      const endTerminatedRun = () => {
        deleteCancelToken(cancelTokenUid);
        mainWindow.webContents.send('main:run-folder-event', {
          type: 'testrun-ended',
          collectionUid,
          folderUid,
          statusText: 'collection run was terminated!',
          runCompletionTime: new Date().toISOString()
        });
      };
      // Tracks the outer runner item currently executing so a nested bru.runRequest
      // can route its oauth2 timeline entry back to this item.
      let currentRunnerEventData = null;

      const abortController = new AbortController();
      saveCancelToken(cancelTokenUid, abortController);

      abortController.signal.addEventListener('abort', () => {
        if (currentAbortController) {
          currentAbortController.abort();
        }
      });

      const runRequestByItemPathname = async (relativeItemPathname, callerBru) => {
        return new Promise(async (resolve, reject) => {
          const format = getCollectionFormat(collection.pathname);
          let itemPathname = path.join(collection.pathname, relativeItemPathname);
          if (itemPathname && !hasRequestExtension(itemPathname, format)) {
            itemPathname = `${itemPathname}.${format}`;
          }
          const _item = cloneDeep(findItemInCollectionByPathname(collection, itemPathname));
          if (_item) {
            // WS/gRPC items live on separate IPC channels and can't be driven via
            // the HTTP runRequest. Record a Skipped row so the user sees feedback.
            if (_item.type === 'ws-request' || _item.type === 'grpc-request') {
              const protocolLabel = _item.type === 'ws-request' ? 'WebSocket' : 'gRPC';
              const startedAt = Date.now();
              callerBru?._recordScriptedRequest?.({
                source: 'runRequest',
                request: {
                  method: (_item.request?.method || 'GET').toString().toUpperCase(),
                  url: _item.request?.url,
                  headers: {},
                  data: null
                },
                response: {
                  statusCode: null,
                  statusText: 'Skipped',
                  headers: {},
                  data: null,
                  dataBuffer: '',
                  size: 0,
                  duration: 0
                },
                error: null,
                startedAt,
                completedAt: startedAt
              });
              resolve({
                status: 'skipped',
                statusText: `bru.runRequest does not support ${protocolLabel} requests`,
                headers: {},
                data: null,
                duration: 0,
                size: 0
              });
              return;
            }

            const startedAt = Date.now();
            let res, err;
            try {
              res = await runRequest({
                item: _item,
                collection,
                envVars,
                processEnvVars,
                runtimeVariables,
                runInBackground: true,
                parentExecutionMode: 'runner',
                parentRunnerEventData: currentRunnerEventData
              });
            } catch (e) {
              err = e;
            }
            const completedAt = Date.now();
            const sent = res?.requestSent || {};
            callerBru?._recordScriptedRequest?.({
              source: 'runRequest',
              ...buildScriptedEntry({
                request: {
                  method: sent.method,
                  url: sent.url || res?.url,
                  headers: sent.headers,
                  data: sent.data
                },
                response: res
                  ? {
                      status: res.status,
                      statusText: res.statusText,
                      headers: res.headers,
                      data: res.data,
                      dataBuffer: res.dataBuffer,
                      size: res.size,
                      duration: res.duration,
                      timeline: res.timeline
                    }
                  : null,
                error: err || (res?.error ? { message: res.error } : null),
                startedAt,
                completedAt
              })
            });
            if (err) {
              reject(err);
              return;
            }
            resolve(res);
            return;
          }
          reject(`bru.runRequest: invalid request path - ${itemPathname}`);
        });
      };

      if (!folder) {
        folder = collection;
      }

      mainWindow.webContents.send('main:run-folder-event', {
        type: 'testrun-started',
        isRecursive: recursive,
        collectionUid,
        folderUid,
        cancelTokenUid
      });

      try {
        let folderRequests = [];

        if (recursive) {
          let sortedFolder = sortFolder(folder);
          folderRequests = getAllRequestsInFolderRecursively(sortedFolder);
        } else {
          each(folder.items, (item) => {
            // Skip transient requests
            if (item.request && !item.isTransient) {
              folderRequests.push(item);
            }
          });

          // sort requests by seq property
          folderRequests = sortByNameThenSequence(folderRequests);
        }

        // Filter requests based on tags
        const includeTags = tags?.include || [];
        const excludeTags = tags?.exclude || [];
        if (includeTags.length || excludeTags.length) {
          const effectiveTagsByUid = getEffectiveTagsByUid(collection);
          folderRequests = folderRequests.filter((request) =>
            isRequestTagsIncluded(effectiveTagsByUid.get(request.uid) || [], includeTags, excludeTags)
          );
        }

        // Filter requests based on selectedRequestUids (for "Configure requests to run")
        if (selectedRequestUids && selectedRequestUids.length > 0) {
          const uidIndexMap = new Map();
          selectedRequestUids.forEach((uid, index) => {
            uidIndexMap.set(uid, index);
          });

          folderRequests = folderRequests
            .filter((request) => uidIndexMap.has(request.uid))
            .sort((a, b) => {
              const indexA = uidIndexMap.get(a.uid);
              const indexB = uidIndexMap.get(b.uid);
              return indexA - indexB;
            });
        }

        let currentRequestIndex = 0;
        let nJumps = 0; // count the number of jumps to avoid infinite loops
        let isFirstRequest = true;
        const throwIfRunCancelled = () => {
          if (abortController.signal.aborted) {
            const error = new Error('Runner execution cancelled');
            error.isCancel = true;
            throw error;
          }
        };

        while (currentRequestIndex < folderRequests.length) {
          throwIfRunCancelled();

          stopRunnerExecution = false;

          const item = cloneDeep(folderRequests[currentRequestIndex]);
          let nextRequestName;
          const itemUid = item.uid;
          const eventData = {
            collectionUid,
            folderUid,
            itemUid
          };
          currentRunnerEventData = eventData;

          const emitRunnerScriptedRequestEvents = (phase, scriptResult) => {
            const entries = scriptResult?.scriptedRequestEntries || [];
            entries.forEach((entry) => {
              mainWindow.webContents.send('main:run-folder-event', {
                type: 'scripted-request',
                ...eventData,
                phase,
                source: entry.source,
                scope: entry.scope || null,
                timestamp: entry.startedAt,
                data: { request: entry.request, response: entry.response, error: entry.error }
              });
            });
          };

          const requestUid = uuid();

          mainWindow.webContents.send('main:run-folder-event', {
            type: 'request-queued',
            requestUid,
            ...eventData
          });

          // Skip gRPC requests
          if (item.type === 'grpc-request') {
            mainWindow.webContents.send('main:run-folder-event', {
              type: 'runner-request-skipped',
              error: 'gRPC requests are skipped in folder/collection runs',
              responseReceived: {
                status: 'skipped',
                statusText: 'gRPC request skipped',
                data: null,
                responseTime: 0,
                headers: null
              },
              ...eventData
            });
            currentRequestIndex++;
            continue;
          }

          if (!isFirstRequest && delay > 0) {
            await setTimeout(delay, undefined, { signal: abortController.signal }).catch(() => {});
          }
          isFirstRequest = false;

          if (abortController.signal.aborted) {
            mainWindow.webContents.send('main:run-folder-event', {
              type: 'runner-request-skipped',
              error: 'Runner execution cancelled',
              responseReceived: {
                status: 'skipped',
                statusText: 'Runner execution cancelled',
                data: null,
                responseTime: 0,
                headers: null
              },
              ...eventData
            });
            throwIfRunCancelled();
          }

          const request = await prepareRequest(item, collection, abortController);
          request.__bruno__executionMode = 'runner';

          const promptVars = await extractPromptVariablesForRequest({ request, collection, envVars, runtimeVariables, processEnvVars });

          if (promptVars.length > 0) {
            mainWindow.webContents.send('main:run-folder-event', {
              type: 'runner-request-skipped',
              error: 'Request has been skipped due to containing prompt variables',
              responseReceived: {
                status: 'skipped',
                statusText: `Prompt variables detected in request. Runner execution is not supported for requests with prompt variables. \n Promps: ${promptVars.join(', ')}`,
                data: null,
                responseTime: 0,
                headers: null
              },
              ...eventData
            });

            currentRequestIndex++;

            continue;
          }

          try {
            // Build certsAndProxyConfig for bru.sendRequest
            const certsAndProxyConfig = await buildCertsAndProxyConfig({
              collectionUid,
              collection,
              collectionPath,
              envVars,
              runtimeVariables,
              processEnvVars,
              request
            });

            // Add certsAndProxyConfig to request object for bru.sendRequest
            request.certsAndProxyConfig = certsAndProxyConfig;

            let preRequestScriptResult;
            let preRequestError = null;
            try {
              preRequestScriptResult = await runPreRequest(
                request,
                requestUid,
                envVars,
                collectionPath,
                collection,
                collectionUid,
                runtimeVariables,
                processEnvVars,
                scriptingConfig,
                runRequestByItemPathname
              );
            } catch (error) {
              console.error('Pre-request script error:', error);
              preRequestError = error;
            }

            if (preRequestError?.partialResults) {
              preRequestScriptResult = preRequestError.partialResults;
              sendVariableUpdates(preRequestScriptResult, { collectionUid, requestUid, collection });
            } else if (preRequestError?.scriptResult) {
              // The script finished but preparing the request failed afterwards
              preRequestScriptResult = preRequestError.scriptResult;
            }

            preRequestScriptResult = appendScriptErrorResult('pre-request', preRequestScriptResult, preRequestError);
            emitRunnerScriptedRequestEvents('pre-request', preRequestScriptResult);

            if (preRequestScriptResult?.results) {
              mainWindow.webContents.send('main:run-folder-event', {
                type: 'test-results-pre-request',
                preRequestTestResults: preRequestScriptResult.results,
                ...eventData
              });
            }

            notifyScriptExecution({
              channel: 'main:run-folder-event',
              basePayload: eventData,
              scriptType: 'pre-request',
              error: preRequestError,
              itemPathname: item.pathname,
              collectionPath,
              scriptMetadata: request.script?.reqMetadata
            });

            const domainsWithCookiesPreRequest = await getDomainsWithCookies();
            mainWindow.webContents.send('main:cookies-update', safeParseJSON(safeStringifyJSON(domainsWithCookiesPreRequest)));

            // Honor bru.runner.stopExecution() even if the script or request preparation threw afterwards
            if (preRequestScriptResult?.stopExecution) {
              stopRunnerExecution = true;
            }

            if (preRequestError) {
              throw preRequestError;
            }

            if (preRequestScriptResult?.nextRequestName !== undefined) {
              nextRequestName = preRequestScriptResult.nextRequestName;
            }

            if (preRequestScriptResult?.skipRequest) {
              mainWindow.webContents.send('main:run-folder-event', {
                type: 'runner-request-skipped',
                error: 'Request has been skipped from pre-request script',
                responseReceived: {
                  status: 'skipped',
                  statusText: 'request skipped via pre-request script',
                  data: null,
                  responseTime: 0,
                  headers: null
                },
                ...eventData
              });
              if (stopRunnerExecution) {
                endTerminatedRun();
                break;
              }
              currentRequestIndex++;
              continue;
            }

            const { data: requestData, dataBuffer: requestDataBuffer } = parseDataFromRequest(request);

            // Remove false Content-Type header (used to stop axios from auto-setting it); no Content-Type was actually set or sent.
            const headersSent = { ...request.headers };
            Object.keys(headersSent).forEach((key) => {
              if (key.toLowerCase() === 'content-type' && headersSent[key] === false) {
                delete headersSent[key];
              }
            });

            let requestSent = {
              url: request.url,
              method: request.method,
              headers: headersSent,
              data: requestData,
              dataBuffer: requestDataBuffer,
              timestamp: Date.now()
            };

            // todo:
            // i have no clue why electron can't send the request object
            // without safeParseJSON(safeStringifyJSON(request.data))
            await sendRunnerRequestSent({
              requestUid,
              itemType: item.type,
              requestSent,
              eventData,
              workspaceUid,
              collectionEnvironment: environment,
              globalEnvironment: collection.globalEnvironment
            });

            currentAbortController = new AbortController();
            request.signal = currentAbortController.signal;
            request.responseType = 'stream';
            const axiosInstance = await configureRequest(
              collectionUid,
              collection,
              request,
              envVars,
              runtimeVariables,
              processEnvVars,
              collectionPath,
              collection.globalEnvironmentVariables
            );

            if (request.oauth2Credentials?.credentials && request.oauth2Credentials?.credentialsId) {
              mainWindow.webContents.send('main:credentials-update', {
                credentials: request?.oauth2Credentials?.credentials,
                url: request?.oauth2Credentials?.url,
                collectionUid,
                credentialsId: request?.oauth2Credentials?.credentialsId,
                ...(request?.oauth2Credentials?.folderUid ? { folderUid: request.oauth2Credentials.folderUid } : { itemUid: item.uid }),
                debugInfo: request?.oauth2Credentials?.debugInfo,
                // Reducer updates the cache but skips the timeline push for 'runner'.
                executionMode: 'runner'
              });

              // RunnerTimeline reads oauth from the runner item, not collection.timeline.
              if (request.oauth2Credentials.debugInfo) {
                mainWindow.webContents.send('main:run-folder-event', {
                  type: 'oauth2-debug',
                  ...eventData,
                  url: request.oauth2Credentials.url,
                  credentialsId: request.oauth2Credentials.credentialsId,
                  debugInfo: request.oauth2Credentials.debugInfo
                });
              }

              const { credentialsId, credentials } = request.oauth2Credentials;
              request.oauth2CredentialVariables = request.oauth2CredentialVariables || {};
              Object.entries(credentials).forEach(([key, value]) => {
                request.oauth2CredentialVariables[`$oauth2.${credentialsId}.${key}`] = value;
              });

              collection.oauth2Credentials = updateCollectionOauth2Credentials({
                itemUid: item.uid,
                collectionUid,
                collectionOauth2Credentials: collection.oauth2Credentials,
                requestOauth2Credentials: request.oauth2Credentials
              });
            }

            let response, responseTime;
            try {
              /** @type {import('axios').AxiosResponse} */
              response = await axiosInstance(refreshExplicitHeaderNames(request));
              response.data = await promisifyStream(response.data, currentAbortController, false);
              completeOpenHop(response.config);
              response.responseTime = measureResponseTime(response.config.metadata);

              const { data, dataBuffer } = parseDataFromResponse(response, request.__brunoDisableParsingResponseJson);
              response.data = data;
              response.dataBuffer = dataBuffer;

              // save cookies
              if (preferencesUtil.shouldStoreCookies()) {
                saveCookies(request.url, response.headers);
              }

              // send domain cookies to renderer
              const domainsWithCookies = await getDomainsWithCookies();

              mainWindow.webContents.send('main:cookies-update', safeParseJSON(safeStringifyJSON(domainsWithCookies)));

              await sendRunnerResponseReceived({
                requestUid,
                responseReceived: {
                  status: response.status,
                  statusText: response.statusText,
                  httpVersion: response.httpVersion || response?.request?.res?.httpVersion || '1.1',
                  headers: response.headers,
                  duration: response.responseTime,
                  dataBuffer: dataBuffer.toString('base64'),
                  size: Buffer.byteLength(dataBuffer),
                  data: response.data,
                  responseTime: response.responseTime,
                  timeline: response.timeline,
                  url: response.request ? response.request.protocol + '//' + response.request.host + response.request.path : null
                },
                disableParsingResponseJson: Boolean(request.__brunoDisableParsingResponseJson),
                eventData
              });
            } catch (error) {
              // Skip further processing if request was cancelled
              if (axios.isCancel(error)) {
                throw error;
              }

              if (error?.response) {
                error.response.data = await promisifyStream(error.response.data, currentAbortController, false);
                completeOpenHop(error.response.config);
                error.response.responseTime = measureResponseTime(error.response.config.metadata);
                const { data, dataBuffer } = parseDataFromResponse(error.response, request.__brunoDisableParsingResponseJson);
                error.response.data = data;
                error.response.dataBuffer = dataBuffer;

                // save cookies (4XX/5XX responses can also set cookies)
                if (preferencesUtil.shouldStoreCookies()) {
                  saveCookies(request.url, error.response.headers);
                }

                response = {
                  status: error.response.status,
                  statusText: error.response.statusText,
                  headers: error.response.headers,
                  duration: error.response.responseTime,
                  dataBuffer: dataBuffer.toString('base64'),
                  size: Buffer.byteLength(dataBuffer),
                  data: error.response.data,
                  responseTime: error.response.responseTime,
                  timeline: error.response.timeline
                };

                // if we get a response from the server, we consider it as a success
                await sendRunnerResponseReceived({
                  requestUid,
                  error: error ? error.message : 'An error occurred while running the request',
                  responseReceived: response,
                  eventData,
                  disableParsingResponseJson: Boolean(request.__brunoDisableParsingResponseJson)
                });
              } else {
                await executeRequestOnFailHandler(request, error, (onFailScriptResult) => {
                  sendVariableUpdates(onFailScriptResult, { collectionUid, requestUid, collection });
                });

                // if it's not a network error, don't continue
                throw error;
              }
            }

            let postResponseScriptResult;
            let postResponseError = null;
            try {
              postResponseScriptResult = await runPostResponse(
                request,
                response,
                requestUid,
                envVars,
                collectionPath,
                collection,
                collectionUid,
                runtimeVariables,
                processEnvVars,
                scriptingConfig,
                runRequestByItemPathname
              );
            } catch (error) {
              console.error('Post-response script error:', error);
              postResponseError = error;
            }

            // Extract partial results from error if available
            // (e.g., if 2 tests pass then script throws, we still want to show those 2 passing tests)
            if (postResponseError?.partialResults) {
              postResponseScriptResult = postResponseError.partialResults;
              sendVariableUpdates(postResponseScriptResult, { collectionUid, requestUid, collection });
            }

            postResponseScriptResult = appendScriptErrorResult('post-response', postResponseScriptResult, postResponseError);
            emitRunnerScriptedRequestEvents('post-response', postResponseScriptResult);

            notifyScriptExecution({
              channel: 'main:run-folder-event',
              basePayload: eventData,
              scriptType: 'post-response',
              error: postResponseError,
              itemPathname: item.pathname,
              collectionPath,
              scriptMetadata: request.script?.resMetadata
            });

            const domainsWithCookiesPostResponse = await getDomainsWithCookies();
            mainWindow.webContents.send('main:cookies-update', safeParseJSON(safeStringifyJSON(domainsWithCookiesPostResponse)));

            if (postResponseScriptResult?.nextRequestName !== undefined) {
              nextRequestName = postResponseScriptResult.nextRequestName;
            }

            if (postResponseScriptResult?.stopExecution) {
              stopRunnerExecution = true;
            }

            // Send post-response test results if available
            if (postResponseScriptResult?.results) {
              mainWindow.webContents.send('main:run-folder-event', {
                type: 'test-results-post-response',
                postResponseTestResults: postResponseScriptResult.results,
                ...eventData
              });
            }

            // run assertions
            const assertions = get(item, 'request.assertions');
            if (assertions) {
              const assertRuntime = new AssertRuntime({ runtime: scriptingConfig?.runtime });
              const results = assertRuntime.runAssertions(
                assertions,
                request,
                response,
                envVars,
                runtimeVariables,
                processEnvVars
              );

              logResults(requestUid, { assertions: results });
              mainWindow.webContents.send('main:run-folder-event', {
                type: 'assertion-results',
                assertionResults: results,
                itemUid: item.uid,
                collectionUid
              });
            }

            const testFile = get(request, 'tests');
            const collectionName = collection?.name;
            if (typeof testFile === 'string') {
              let testResults = null;
              let testError = null;

              try {
                const testRuntime = new TestRuntime({ runtime: scriptingConfig?.runtime });
                testResults = await testRuntime.runTests(
                  testFile,
                  request,
                  response,
                  envVars,
                  runtimeVariables,
                  collectionPath,
                  onConsoleLog,
                  processEnvVars,
                  scriptingConfig,
                  runRequestByItemPathname,
                  collectionName
                );
              } catch (error) {
                testError = error;

                if (error.partialResults) {
                  testResults = error.partialResults;
                } else {
                  testResults = {
                    request,
                    envVariables: envVars,
                    runtimeVariables,
                    globalEnvironmentVariables: request?.globalEnvironmentVariables || {},
                    results: [],
                    nextRequestName: null
                  };
                }
              }

              testResults = appendScriptErrorResult('test', testResults, testError);
              emitRunnerScriptedRequestEvents('tests', testResults);

              if (testResults?.nextRequestName !== undefined) {
                nextRequestName = testResults.nextRequestName;
              }

              if (testResults?.stopExecution) {
                stopRunnerExecution = true;
              }

              logResults(requestUid, { tests: testResults.results });
              mainWindow.webContents.send('main:run-folder-event', {
                type: 'test-results',
                testResults: testResults.results,
                ...eventData
              });

              sendVariableUpdates(testResults, { collectionUid, requestUid, collection });
              resetOauth2Credentials({ oauth2CredentialsToReset: testResults.oauth2CredentialsToReset, request, collectionUid });

              notifyScriptExecution({
                channel: 'main:run-folder-event',
                basePayload: eventData,
                scriptType: 'test',
                error: testError,
                itemPathname: item.pathname,
                collectionPath,
                scriptMetadata: request.testsMetadata
              });

              const domainsWithCookiesTest = await getDomainsWithCookies();
              mainWindow.webContents.send('main:cookies-update', safeParseJSON(safeStringifyJSON(domainsWithCookiesTest)));
            }
          } catch (error) {
            // The hops made before a failed authorization explain the failure.
            if (request.oauth2 && error?.debugInfo) {
              mainWindow.webContents.send('main:run-folder-event', {
                type: 'oauth2-debug',
                ...eventData,
                debugInfo: error.debugInfo
              });
            }

            mainWindow.webContents.send('main:run-folder-event', {
              type: 'error',
              error: error ? error.message : 'An error occurred while running the request',
              responseReceived: { httpVersionError: getHttpVersionError(request.__brunoHttpVersion, error) },
              ...eventData
            });
          }

          if (stopRunnerExecution) {
            endTerminatedRun();
            break;
          }

          if (nextRequestName !== undefined) {
            nJumps++;
            if (nJumps > 10000) {
              throw new Error('Too many jumps, possible infinite loop');
            }
            if (nextRequestName === null) {
              break;
            }
            const nextRequestIdx = folderRequests.findIndex((request) => request.name === nextRequestName);
            if (nextRequestIdx >= 0) {
              currentRequestIndex = nextRequestIdx;
            } else {
              console.error('Could not find request with name \'' + nextRequestName + '\'');
              currentRequestIndex++;
            }
          } else {
            currentRequestIndex++;
          }
        }

        deleteCancelToken(cancelTokenUid);
        if (!stopRunnerExecution) {
          mainWindow.webContents.send('main:run-folder-event', {
            type: 'testrun-ended',
            collectionUid,
            folderUid,
            runCompletionTime: new Date().toISOString()
          });
        }
      } catch (error) {
        console.log('error', error);
        deleteCancelToken(cancelTokenUid);
        mainWindow.webContents.send('main:run-folder-event', {
          type: 'testrun-ended',
          collectionUid,
          folderUid,
          runCompletionTime: new Date().toISOString(),
          error: error && !error.isCancel ? error : null
        });
      }
    }
  );

  // save response to file
  ipcMain.handle('renderer:save-response-to-file', async (event, response, url, pathname) => {
    try {
      const getHeaderValue = (headerName) => {
        const headersArray = typeof response.headers === 'object' ? Object.entries(response.headers) : [];

        if (headersArray.length > 0) {
          const header = headersArray.find((header) => header[0] === headerName);
          if (header && header.length > 1) {
            return header[1];
          }
        }
      };

      const getFileNameFromContentDispositionHeader = () => {
        const contentDisposition = getHeaderValue('content-disposition');
        try {
          const disposition = contentDispositionParser.parse(contentDisposition);
          return disposition && disposition.parameters['filename'];
        } catch (error) { }
      };

      const getFileNameFromUrlPath = () => {
        const lastPathLevel = new URL(url).pathname.split('/').pop();
        if (lastPathLevel && /\..+/.exec(lastPathLevel)) {
          return lastPathLevel;
        }
      };

      const getFileNameBasedOnContentTypeHeader = () => {
        const contentType = getHeaderValue('content-type');
        const extension = (contentType && mime.extension(contentType)) || 'txt';
        return `response.${extension}`;
      };

      const getEncodingFormat = () => {
        const contentType = getHeaderValue('content-type');
        const extension = mime.extension(contentType) || 'txt';
        return ['json', 'xml', 'html', 'yml', 'yaml', 'txt'].includes(extension) ? 'utf-8' : 'base64';
      };

      const determineFileName = () => {
        return (
          getFileNameFromContentDispositionHeader() || getFileNameFromUrlPath() || getFileNameBasedOnContentTypeHeader()
        );
      };

      const dirPath = pathname ? path.dirname(pathname) : app.getPath('downloads');
      const fileName = determineFileName();
      const filePath = await chooseFileToSave(mainWindow, path.join(dirPath, fileName));
      if (filePath && !response.dataBuffer && typeof response.storedRequestUid === 'string') {
        await requestLogs.saveResponseBody(response.storedRequestUid, filePath);
        return { success: true, filePath };
      }
      if (filePath) {
        const encoding = getEncodingFormat();
        const data = Buffer.from(response.dataBuffer, 'base64');
        if (encoding === 'utf-8') {
          await writeFile(filePath, data);
        } else {
          await writeFile(filePath, data, true);
        }
        return { success: true, filePath };
      }
      return { success: false, cancelled: true };
    } catch (error) {
      return Promise.reject(error);
    }
  });
};

/**
 * Executes the custom error handler if it exists on the request
 * @param {Object} request - The request object that may contain an onFailHandler
 * @param {Error} error - The error that occurred
 * @param {Function} onResult - Callback for handling the script result
 */
const executeRequestOnFailHandler = async (request, error, onResult) => {
  if (!request || typeof request.onFailHandler !== 'function') {
    return;
  }

  try {
    const result = await request.onFailHandler(error);
    if (result && typeof onResult === 'function') {
      onResult(result);
    }
    return result;
  } catch (handlerError) {
    console.error('Error executing onFail handler', handlerError);
    // @TODO: This is a temporary solution to display the error message in the response pane. Revisit and handle properly.
    error.message = `1. Request failed: ${error.message || ERROR_OCCURRED_WHILE_EXECUTING_REQUEST}\n2. Error executing onFail handler: ${handlerError.message || 'Unknown error'}`;
  }
};

const registerAllNetworkIpc = (mainWindow) => {
  registerNetworkIpc(mainWindow);
  registerGrpcEventHandlers(mainWindow);
  registerWsEventHandlers(mainWindow);
};

module.exports = registerAllNetworkIpc;
module.exports.configureRequest = configureRequest;
module.exports.getCertsAndProxyConfig = getCertsAndProxyConfig;
module.exports.fetchGqlSchemaHandler = fetchGqlSchemaHandler;
module.exports.executeRequestOnFailHandler = executeRequestOnFailHandler;
module.exports.buildResponseBodyFromStreamChunks = buildResponseBodyFromStreamChunks;
module.exports.promisifyStream = promisifyStream;
module.exports.hasStreamHeaders = hasStreamHeaders;
