const parseUrl = require('url').parse;
const https = require('node:https');
const http = require('node:http');
const { interpolateString } = require('../ipc/network/interpolate-string');
const { SocksProxyAgent } = require('socks-proxy-agent');
const { HttpProxyAgent } = require('http-proxy-agent');
const { isEmpty, get, isUndefined, isNull } = require('lodash');
const { isProxyEnabledForUrl } = require('@usebruno/common');
const {
  getCACertificates,
  getOrCreateHttpsAgent,
  getOrCreateHttpAgent,
  resolveAgentsFromPac,
  PatchedHttpsProxyAgent
} = require('@usebruno/requests');
const { preferencesUtil } = require('../store/preferences');
const { getCachedSystemProxy } = require('../store/system-proxy');

const DEFAULT_PORTS = {
  ftp: 21,
  gopher: 70,
  http: 80,
  https: 443,
  ws: 80,
  wss: 443
};
/**
 * check for proxy bypass, copied form 'proxy-from-env'
 */
const shouldUseProxy = (url, proxyBypass) => {
  if (proxyBypass === '*') {
    return false; // Never proxy if wildcard is set.
  }

  // use proxy if no proxyBypass is set
  if (!proxyBypass || typeof proxyBypass !== 'string' || isEmpty(proxyBypass.trim())) {
    return true;
  }

  const parsedUrl = typeof url === 'string' ? parseUrl(url) : url || {};
  let proto = parsedUrl.protocol;
  let hostname = parsedUrl.host;
  let port = parsedUrl.port;
  if (typeof hostname !== 'string' || !hostname || typeof proto !== 'string') {
    return false; // Don't proxy URLs without a valid scheme or host.
  }

  proto = proto.split(':', 1)[0];
  // Stripping ports in this way instead of using parsedUrl.hostname to make
  // sure that the brackets around IPv6 addresses are kept.
  hostname = hostname.replace(/:\d*$/, '');
  port = parseInt(port) || DEFAULT_PORTS[proto] || 0;

  return proxyBypass.split(/[,;\s]/).every(function (dontProxyFor) {
    if (!dontProxyFor) {
      return true; // Skip zero-length hosts.
    }
    const parsedProxy = dontProxyFor.match(/^(.+):(\d+)$/);
    let parsedProxyHostname = parsedProxy ? parsedProxy[1] : dontProxyFor;
    const parsedProxyPort = parsedProxy ? parseInt(parsedProxy[2]) : 0;
    if (parsedProxyPort && parsedProxyPort !== port) {
      return true; // Skip if ports don't match.
    }

    if (!/^[.*]/.test(parsedProxyHostname)) {
      // No wildcards, so stop proxying if there is an exact match.
      return hostname !== parsedProxyHostname;
    }

    if (parsedProxyHostname.charAt(0) === '*') {
      // Remove leading wildcard.
      parsedProxyHostname = parsedProxyHostname.slice(1);
    }
    // Stop proxying if the hostname ends with the no_proxy host.
    return !hostname.endsWith(parsedProxyHostname);
  });
};

async function setupProxyAgents({
  requestConfig,
  proxyMode = 'off',
  proxyModeReason = '',
  proxyConfig,
  httpsAgentRequestFields,
  interpolationOptions,
  timeline
}) {
  if (timeline) {
    let modeMsg = `Proxy mode: ${proxyMode}`;
    if (proxyMode === 'pac') modeMsg += ` | PAC URL: ${get(proxyConfig, 'pac.source') || '(empty)'}`;
    else if (proxyMode === 'on') modeMsg += ` | ${get(proxyConfig, 'protocol')}://${get(proxyConfig, 'hostname')}:${get(proxyConfig, 'port')}`;
    else if (proxyMode === 'off' && proxyModeReason) modeMsg += ` (${proxyModeReason})`;
    timeline.push({ timestamp: new Date(), type: 'info', message: modeMsg });
  }

  // Clear stale agents so we always recreate them for the current URL
  // (handles protocol switches, host changes, and proxy-bypass rules on redirects).
  delete requestConfig.httpAgent;
  delete requestConfig.httpsAgent;

  const disableCache = !preferencesUtil.isSslSessionCachingEnabled();

  // keepAlive defaults to true; pass false to omit Connection.
  const keepAlive = httpsAgentRequestFields?.keepAlive !== false;

  // Ensure TLS options are properly set
  const tlsOptions = {
    ...httpsAgentRequestFields,
    // Enable all secure protocols by default
    secureProtocol: undefined,
    // Allow Node.js to choose the protocol
    minVersion: 'TLSv1',
    rejectUnauthorized: httpsAgentRequestFields.rejectUnauthorized !== undefined ? httpsAgentRequestFields.rejectUnauthorized : true,
    keepAlive
  };

  const parsedUrl = parseUrl(requestConfig.url);
  const isHttpsRequest = parsedUrl.protocol === 'https:';
  const hostname = parsedUrl.hostname || null;

  if (proxyMode === 'on') {
    const shouldProxy = shouldUseProxy(requestConfig.url, get(proxyConfig, 'bypassProxy', ''));
    const shouldProxyProtocol = isProxyEnabledForUrl(get(proxyConfig, 'targetProtocols'), requestConfig.url);
    if (shouldProxy && !shouldProxyProtocol && timeline) {
      timeline.push({
        timestamp: new Date(),
        type: 'info',
        message: `Proxy skipped: ${isHttpsRequest ? 'HTTPS' : 'HTTP'} traffic is not enabled in proxy settings`
      });
    }
    if (shouldProxy && shouldProxyProtocol) {
      const proxyProtocol = interpolateString(get(proxyConfig, 'protocol'), interpolationOptions);
      const proxyHostname = interpolateString(get(proxyConfig, 'hostname'), interpolationOptions);
      const proxyPort = interpolateString(get(proxyConfig, 'port'), interpolationOptions);
      const proxyAuthEnabled = !get(proxyConfig, 'auth.disabled', false);
      const socksEnabled = proxyProtocol.includes('socks');

      let uriPort = isUndefined(proxyPort) || isNull(proxyPort) ? '' : `:${proxyPort}`;
      let proxyUri;
      if (proxyAuthEnabled) {
        const proxyAuthUsername = encodeURIComponent(interpolateString(get(proxyConfig, 'auth.username'), interpolationOptions));
        const proxyAuthPassword = encodeURIComponent(interpolateString(get(proxyConfig, 'auth.password'), interpolationOptions));
        proxyUri = `${proxyProtocol}://${proxyAuthUsername}:${proxyAuthPassword}@${proxyHostname}${uriPort}`;
      } else {
        proxyUri = `${proxyProtocol}://${proxyHostname}${uriPort}`;
      }

      // When the proxy itself uses HTTPS, the agent connecting to it needs TLS options
      // (e.g., ca certs) even for plain HTTP requests
      const isHttpsProxy = proxyProtocol === 'https';
      const httpProxyAgentOptions = isHttpsProxy ? { keepAlive, ...tlsOptions } : { keepAlive };

      // Only set the agent needed for the request protocol
      if (socksEnabled) {
        if (isHttpsRequest) {
          requestConfig.httpsAgent = getOrCreateHttpsAgent({ AgentClass: SocksProxyAgent, options: tlsOptions, proxyUri, timeline, disableCache, hostname });
        } else {
          requestConfig.httpAgent = getOrCreateHttpAgent({ AgentClass: SocksProxyAgent, options: httpProxyAgentOptions, proxyUri, timeline, disableCache, hostname });
        }
      } else {
        if (isHttpsRequest) {
          requestConfig.httpsAgent = getOrCreateHttpsAgent({ AgentClass: PatchedHttpsProxyAgent, options: tlsOptions, proxyUri, timeline, disableCache, hostname });
        } else {
          requestConfig.httpAgent = getOrCreateHttpAgent({ AgentClass: HttpProxyAgent, options: httpProxyAgentOptions, proxyUri, timeline, disableCache, hostname });
        }
      }
    }
  } else if (proxyMode === 'system') {
    const { http_proxy, https_proxy, no_proxy, pac_url } = proxyConfig || {};

    // If the OS is configured with a PAC URL, resolve it using the existing PAC infrastructure
    if (pac_url) {
      if (timeline) timeline.push({ timestamp: new Date(), type: 'info', message: `Resolving system PAC: ${pac_url}` });
      try {
        const { directives, httpAgent, httpsAgent } = await resolveAgentsFromPac({ pacSource: pac_url, requestUrl: requestConfig.url, requestProtocol: isHttpsRequest ? 'https' : 'http', tlsOptions, httpsAgentRequestFields, timeline, disableCache, hostname });
        if (httpAgent) requestConfig.httpAgent = httpAgent;
        if (httpsAgent) requestConfig.httpsAgent = httpsAgent;
        if (directives) {
          if (timeline) { timeline.push({ timestamp: new Date(), type: 'info', message: `PAC directives: ${directives.join('; ')}` }); }
        } else {
          if (timeline) { timeline.push({ timestamp: new Date(), type: 'info', message: 'System PAC resolved: DIRECT (no proxy)' }); }
        }
      } catch (err) {
        if (timeline) { timeline.push({ timestamp: new Date(), type: 'error', message: `System PAC resolution failed: ${err.message}` }); }
      }
    } else {
      const shouldUseSystemProxy = shouldUseProxy(requestConfig.url, no_proxy || '');
      if (shouldUseSystemProxy) {
        try {
          if (http_proxy?.length && !isHttpsRequest) {
            const parsedHttpProxy = new URL(http_proxy);
            const isHttpsSystemProxy = parsedHttpProxy.protocol === 'https:';
            const systemHttpProxyAgentOptions = isHttpsSystemProxy ? { keepAlive, ...tlsOptions } : { keepAlive };
            if (timeline) {
              timeline.push({
                timestamp: new Date(),
                type: 'info',
                message: `Using system proxy: ${http_proxy}`
              });
            }
            requestConfig.httpAgent = getOrCreateHttpAgent({ AgentClass: HttpProxyAgent, options: systemHttpProxyAgentOptions, proxyUri: http_proxy, timeline, disableCache, hostname });
          }
        } catch (error) {
          throw new Error(`Invalid system http_proxy "${http_proxy}": ${error.message}`);
        }
        try {
          if (https_proxy?.length && isHttpsRequest) {
            new URL(https_proxy);
            if (timeline) {
              timeline.push({
                timestamp: new Date(),
                type: 'info',
                message: `Using system proxy: ${https_proxy}`
              });
            }
            requestConfig.httpsAgent = getOrCreateHttpsAgent({ AgentClass: PatchedHttpsProxyAgent, options: tlsOptions, proxyUri: https_proxy, timeline, disableCache, hostname });
          }
        } catch (error) {
          throw new Error(`Invalid system https_proxy "${https_proxy}": ${error.message}`);
        }
      }
    }
  } else if (proxyMode === 'pac') {
    const pacSource = get(proxyConfig, 'pac.source');
    if (pacSource) {
      if (timeline) timeline.push({ timestamp: new Date(), type: 'info', message: `Resolving PAC: ${pacSource}` });
      try {
        const { directives, httpAgent, httpsAgent } = await resolveAgentsFromPac({ pacSource, requestUrl: requestConfig.url, requestProtocol: isHttpsRequest ? 'https' : 'http', tlsOptions, httpsAgentRequestFields, timeline, disableCache, hostname });
        if (httpAgent) requestConfig.httpAgent = httpAgent;
        if (httpsAgent) requestConfig.httpsAgent = httpsAgent;
        if (directives) {
          if (timeline) timeline.push({ timestamp: new Date(), type: 'info', message: `PAC directives: ${directives.join('; ')}` });
        } else {
          if (timeline) timeline.push({ timestamp: new Date(), type: 'info', message: 'PAC resolved: DIRECT (no proxy)' });
        }
      } catch (err) {
        if (timeline) timeline.push({ timestamp: new Date(), type: 'error', message: `PAC resolution failed: ${err.message}` });
      }
    }
  }

  if (!requestConfig.httpAgent && !requestConfig.httpsAgent) {
    if (isHttpsRequest) {
      requestConfig.httpsAgent = getOrCreateHttpsAgent({ AgentClass: https.Agent, options: tlsOptions, proxyUri: null, timeline, disableCache, hostname });
    } else {
      requestConfig.httpAgent = getOrCreateHttpAgent({ AgentClass: http.Agent, options: { keepAlive }, proxyUri: null, timeline, disableCache, hostname });
    }
  }
}

// Same directive parse as resolveAgentsFromPac. Git cannot take Node agents, only a URI.
const proxyUriFromPacDirective = (directive) => {
  if (!directive) {
    return null;
  }
  if (/^(PROXY|HTTPS?)\s+/i.test(directive)) {
    const parts = directive.split(/\s+/);
    const hostPort = parts[1];
    if (!hostPort) {
      return null;
    }
    const scheme = parts[0].toUpperCase() === 'HTTPS' ? 'https' : 'http';
    return `${scheme}://${hostPort}`;
  }
  if (/^SOCKS/i.test(directive)) {
    const parts = directive.split(/\s+/);
    const hostPort = parts[1];
    if (!hostPort) {
      return null;
    }
    return `${/^SOCKS4\s/i.test(directive) ? 'socks4' : 'socks5'}://${hostPort}`;
  }
  return null;
};

const resolveHttpHttpsAgents = async (url, options = {}) => {
  const shouldVerifyTls = options.verifyTls || preferencesUtil.shouldVerifyTls();
  let httpsAgent;
  let httpAgent;
  let resolvedProxyUri = null;
  const httpsAgentRequestFields = {
    keepAlive: true
  };
  if (!shouldVerifyTls) {
    httpsAgentRequestFields['rejectUnauthorized'] = false;
  }

  // Only load CA certificates if SSL validation is enabled (otherwise they're unused)
  if (shouldVerifyTls) {
    const caCertFilePath = preferencesUtil.shouldUseCustomCaCertificate() && preferencesUtil.getCustomCaCertificateFilePath();
    const caCertificatesData = getCACertificates({
      caCertFilePath,
      shouldKeepDefaultCerts: preferencesUtil.shouldKeepDefaultCaCertificates()
    });
    httpsAgentRequestFields['ca'] = caCertificatesData.caCertificates || [];
  }

  const disableCache = options.disableCache || !preferencesUtil.isSslSessionCachingEnabled();
  let hostname = null;
  let isHttpsRequest = true;
  try {
    const parsedUrl = new URL(url);
    hostname = parsedUrl.hostname || null;
    isHttpsRequest = parsedUrl.protocol === 'https:';
  } catch (e) {}

  const tlsOptions = {
    ...httpsAgentRequestFields,
    secureProtocol: undefined,
    minVersion: 'TLSv1',
    rejectUnauthorized: httpsAgentRequestFields.rejectUnauthorized !== undefined ? httpsAgentRequestFields.rejectUnauthorized : true,
    keepAlive: true
  };

  const globalProxy = preferencesUtil.getGlobalProxyConfig();
  const globalDisabled = get(globalProxy, 'disabled', false);
  const globalSource = get(globalProxy, 'source', 'manual');
  const globalProxyConfigData = get(globalProxy, 'config', globalProxy);

  let proxyMode = 'off';
  if (!globalDisabled) {
    if (globalSource === 'pac') proxyMode = 'pac';
    else if (globalSource === 'inherit') proxyMode = 'system';
    else proxyMode = 'on';
  }

  // Resolve agents from a PAC source and apply them.
  const applyPacAgents = async (pacSource) => {
    try {
      const { httpAgent: pacHttpAgent, httpsAgent: pacHttpsAgent, directives } = await resolveAgentsFromPac({
        pacSource,
        requestUrl: url,
        requestProtocol: isHttpsRequest ? 'https' : 'http',
        tlsOptions,
        httpsAgentRequestFields,
        disableCache,
        hostname
      });
      if (pacHttpAgent) httpAgent = pacHttpAgent;
      if (pacHttpsAgent) httpsAgent = pacHttpsAgent;
      resolvedProxyUri = proxyUriFromPacDirective(directives && directives[0]);
    } catch (err) {
      console.warn('PAC resolution failed:', err);
    }
  };

  if (proxyMode === 'on') {
    const hasProxyHostname = !options.skipProxyWithoutHostname || Boolean(get(globalProxyConfigData, 'hostname'));
    const shouldProxy = hasProxyHostname
      && shouldUseProxy(url, get(globalProxyConfigData, 'bypassProxy', ''))
      && isProxyEnabledForUrl(get(globalProxyConfigData, 'targetProtocols'), url);
    if (shouldProxy) {
      const proxyProtocol = get(globalProxyConfigData, 'protocol');
      const proxyHostname = get(globalProxyConfigData, 'hostname');
      const proxyPort = get(globalProxyConfigData, 'port');
      const proxyAuthEnabled = !get(globalProxyConfigData, 'auth.disabled', false);
      const socksEnabled = proxyProtocol && proxyProtocol.includes('socks');
      const uriPort = isUndefined(proxyPort) || isNull(proxyPort) ? '' : `:${proxyPort}`;
      let proxyUri;
      if (proxyAuthEnabled) {
        const proxyAuthUsername = encodeURIComponent(get(globalProxyConfigData, 'auth.username', ''));
        const proxyAuthPassword = encodeURIComponent(get(globalProxyConfigData, 'auth.password', ''));
        proxyUri = `${proxyProtocol}://${proxyAuthUsername}:${proxyAuthPassword}@${proxyHostname}${uriPort}`;
      } else {
        proxyUri = `${proxyProtocol}://${proxyHostname}${uriPort}`;
      }
      resolvedProxyUri = proxyUri;

      const isHttpsProxy = proxyProtocol === 'https';
      const httpProxyAgentOptions = isHttpsProxy ? { keepAlive: true, ...tlsOptions } : { keepAlive: true };

      if (socksEnabled) {
        if (isHttpsRequest) {
          httpsAgent = getOrCreateHttpsAgent({ AgentClass: SocksProxyAgent, options: tlsOptions, proxyUri, disableCache, hostname });
        } else {
          httpAgent = getOrCreateHttpAgent({ AgentClass: SocksProxyAgent, options: httpProxyAgentOptions, proxyUri, disableCache, hostname });
        }
      } else {
        if (isHttpsRequest) {
          httpsAgent = getOrCreateHttpsAgent({ AgentClass: PatchedHttpsProxyAgent, options: tlsOptions, proxyUri, disableCache, hostname });
        } else {
          httpAgent = getOrCreateHttpAgent({ AgentClass: HttpProxyAgent, options: httpProxyAgentOptions, proxyUri, disableCache, hostname });
        }
      }
    }
  } else if (proxyMode === 'system') {
    const systemProxyConfig = (await getCachedSystemProxy()) || {};
    const { http_proxy, https_proxy, no_proxy, pac_url } = systemProxyConfig;
    if (pac_url) {
      await applyPacAgents(pac_url);
    } else {
      const shouldUseSystemProxy = shouldUseProxy(url, no_proxy || '');
      if (shouldUseSystemProxy) {
        try {
          if (http_proxy?.length && !isHttpsRequest) {
            const parsedHttpProxy = new URL(http_proxy);
            const isHttpsSystemProxy = parsedHttpProxy.protocol === 'https:';
            const systemHttpProxyAgentOptions = isHttpsSystemProxy ? { keepAlive: true, ...tlsOptions } : { keepAlive: true };
            httpAgent = getOrCreateHttpAgent({ AgentClass: HttpProxyAgent, options: systemHttpProxyAgentOptions, proxyUri: http_proxy, disableCache, hostname });
            resolvedProxyUri = http_proxy;
          }
        } catch (error) {
          throw new Error('Invalid system http_proxy');
        }
        try {
          if (https_proxy?.length && isHttpsRequest) {
            new URL(https_proxy);
            httpsAgent = getOrCreateHttpsAgent({ AgentClass: PatchedHttpsProxyAgent, options: tlsOptions, proxyUri: https_proxy, disableCache, hostname });
            resolvedProxyUri = https_proxy;
          }
        } catch (error) {
          throw new Error('Invalid system https_proxy');
        }
      }
    }
  } else if (proxyMode === 'pac') {
    const pacSource = get(globalProxy, 'pac.source');
    if (pacSource) {
      await applyPacAgents(pacSource);
    }
  }

  if (!httpAgent && !httpsAgent) {
    if (isHttpsRequest) {
      httpsAgent = getOrCreateHttpsAgent({ AgentClass: https.Agent, options: tlsOptions, disableCache, hostname });
    } else {
      httpAgent = getOrCreateHttpAgent({ AgentClass: http.Agent, options: { keepAlive: true }, disableCache, hostname });
    }
  }

  return { httpsAgent, httpAgent, proxyMode, proxyUri: resolvedProxyUri };
};

module.exports = {
  shouldUseProxy,
  PatchedHttpsProxyAgent,
  setupProxyAgents,
  resolveHttpHttpsAgents
};
