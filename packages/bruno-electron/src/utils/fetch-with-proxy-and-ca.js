const http = require('node:http');
const https = require('node:https');
const { Readable } = require('node:stream');
const { app } = require('electron');
const { preferencesUtil } = require('../store/preferences');
const { resolveHttpHttpsAgents } = require('./proxy-util');

const NULL_BODY_STATUSES = new Set([204, 205, 304]);
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

const getCustomCaCertificateFilePath = () => {
  if (!preferencesUtil.shouldUseCustomCaCertificate()) return null;
  return preferencesUtil.getCustomCaCertificateFilePath() || null;
};

const toResponseHeaders = (rawHeaders) => {
  const headers = new Headers();
  for (const [name, value] of Object.entries(rawHeaders)) {
    for (const item of [].concat(value)) {
      headers.append(name, item);
    }
  }
  return headers;
};

const toRequestHeaders = (initHeaders) => {
  const headers = new Headers(initHeaders);
  if (!headers.has('user-agent')) {
    headers.set('user-agent', `bruno-runtime/${app.getVersion()}`);
  }
  return Object.fromEntries(headers);
};

const describeRedirectTarget = (url, location) => {
  try {
    const target = new URL(location, url);
    return `to ${target.origin}${target.pathname}`;
  } catch (error) {
    return 'to an invalid address';
  }
};

const redirectError = (url, location) => {
  return new Error(`${url.origin} redirected the request ${describeRedirectTarget(url, location)}. Redirects are not followed when a proxy or a custom CA certificate is in use. Update the URL to point to the final address.`);
};

const requestWithAgent = (url, init, agent) => new Promise((resolve, reject) => {
  const { signal } = init;
  if (signal?.aborted) {
    reject(signal.reason);
    return;
  }

  let response = null;
  const transport = url.protocol === 'https:' ? https : http;
  const request = transport.request(url, {
    method: init.method || 'GET',
    headers: toRequestHeaders(init.headers),
    agent
  });

  const onAbort = () => {
    if (response) response.destroy(signal.reason);
    request.destroy(signal.reason);
  };
  const finish = () => {
    if (signal) signal.removeEventListener('abort', onAbort);
    agent.destroy();
  };
  if (signal) signal.addEventListener('abort', onAbort, { once: true });

  request.on('error', (error) => {
    finish();
    reject(error);
  });

  request.on('response', (incoming) => {
    const { statusCode, statusMessage, headers } = incoming;

    if (REDIRECT_STATUSES.has(statusCode) && headers.location) {
      incoming.on('close', finish);
      incoming.resume();
      reject(redirectError(url, headers.location));
      return;
    }

    response = incoming;
    incoming.on('close', finish);

    const hasBody = !NULL_BODY_STATUSES.has(statusCode);
    if (!hasBody) incoming.resume();

    resolve(new Response(hasBody ? Readable.toWeb(incoming) : null, {
      status: statusCode,
      statusText: statusMessage,
      headers: toResponseHeaders(headers)
    }));
  });

  request.end(init.body);
});

const fetchWithProxyAndCa = async (input, init = {}) => {
  const url = new URL(input);
  const isHttps = url.protocol === 'https:';
  const usesCustomCa = isHttps && Boolean(getCustomCaCertificateFilePath());

  const { httpAgent, httpsAgent, proxyUri } = await resolveHttpHttpsAgents(url.href, {
    verifyTls: true,
    disableCache: true,
    skipProxyWithoutHostname: true
  });
  if (!proxyUri && !usesCustomCa) {
    return fetch(input, init);
  }

  return requestWithAgent(url, init, isHttps ? httpsAgent : httpAgent);
};

module.exports = { fetchWithProxyAndCa };
