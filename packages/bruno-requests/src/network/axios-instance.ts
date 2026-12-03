import { default as axios, AxiosRequestConfig, AxiosRequestHeaders, AxiosResponse, InternalAxiosRequestConfig } from 'axios';
import http from 'node:http';
import https from 'node:https';
import { parseIpv6ZoneUrl } from '@usebruno/common/utils';
import { addHttp2RetryInterceptor } from '../utils/http2';

/**
 *
 * @param {Object} customRequestConfig options - partial AxiosRequestConfig
 *
 * @returns {import('axios').AxiosInstance} Configured Axios instance
 *
 * @example
 * const instance = makeAxiosInstance({
 *   maxRedirects: 0,
 *   proxy: false,
 *   headers: {
 *       "User-Agent": `bruno-runtime/_version_`
 *   },
 * });
 */

type ModifiedInternalAxiosRequestConfig = InternalAxiosRequestConfig & {
  startTime: number;
  __headersToDelete?: string[];
};

type ModifiedAxiosResponse = AxiosResponse & {
  responseTime: number;
};

const baseRequestConfig: Partial<AxiosRequestConfig> = {
  proxy: false,
  httpAgent: new http.Agent({ keepAlive: true }),
  httpsAgent: new https.Agent({ keepAlive: true }),
  transformRequest: function transformRequest(data: any, headers: AxiosRequestHeaders) {
    const contentType = headers.getContentType() || '';
    const hasJSONContentType = contentType.includes('json');
    if (typeof data === 'string' && hasJSONContentType) {
      return data;
    }

    if (Array.isArray(axios.defaults.transformRequest)) {
      axios.defaults.transformRequest.forEach((tr) => {
        data = tr.call(this, data, headers);
      });
    }

    return data;
  }
};

const DEFAULT_AGENT_KEY = {};
const wrappedZoneAgents = new WeakMap<object, Map<string, http.Agent | https.Agent>>();

const normalizeHost = (host: unknown): string =>
  String(host ?? '')
    .replace(/^\[|\]$/g, '')
    .toLowerCase();

const isProxyAgentInstance = (agent: any): boolean => {
  if (!agent || typeof agent !== 'object') {
    return false;
  }
  const ctorName = agent.constructor?.name || '';
  return ctorName.includes('ProxyAgent') || typeof agent.connect === 'function';
};

const getOrCreateZonedAgent = (
  baseAgent: any,
  isHttps: boolean,
  normalizedIpv6Host: string,
  ipv6HostWithZone: string
) => {
  // Do not replace proxy agents (proxy connects to proxy host, not directly to link-local interface)
  if (isProxyAgentInstance(baseAgent)) {
    return baseAgent;
  }

  const keyObj = baseAgent && typeof baseAgent === 'object' ? baseAgent : DEFAULT_AGENT_KEY;
  const poolKey = `${isHttps ? 'https' : 'http'}|${normalizedIpv6Host}|${ipv6HostWithZone}`;

  let zoneMap = wrappedZoneAgents.get(keyObj);
  if (!zoneMap) {
    zoneMap = new Map();
    wrappedZoneAgents.set(keyObj, zoneMap);
  }
  const existing = zoneMap.get(poolKey);
  if (existing) {
    return existing;
  }

  // Create an independently owned Agent instance so sockets/freeSockets pools are isolated per zone
  const baseOptions = baseAgent?.options ? { ...baseAgent.options } : {};
  const keepAlive = baseAgent?.keepAlive ?? baseOptions.keepAlive ?? true;
  const zonedAgent = isHttps
    ? new https.Agent({ ...baseOptions, keepAlive })
    : new http.Agent({ ...baseOptions, keepAlive });

  const baseCreateConnection =
    typeof baseAgent?.createConnection === 'function'
      ? baseAgent.createConnection.bind(baseAgent)
      : zonedAgent.createConnection.bind(zonedAgent);

  zonedAgent.createConnection = (options: any, callback?: any) => {
    const targetHost = normalizeHost(options?.host || options?.hostname);
    if (targetHost === normalizedIpv6Host) {
      return baseCreateConnection({ ...options, host: ipv6HostWithZone }, callback);
    }
    return baseCreateConnection(options, callback);
  };

  zoneMap.set(poolKey, zonedAgent);
  return zonedAgent;
};

const hasHostHeader = (headers: any): boolean => {
  if (!headers) return false;
  if (typeof headers.has === 'function') {
    return Boolean(headers.has('Host'));
  }
  return Object.keys(headers).some((k) => k.toLowerCase() === 'host' && headers[k] != null);
};

const setHostHeader = (headers: any, value: string): void => {
  if (!headers) return;
  if (typeof headers.set === 'function') {
    headers.set('Host', value);
  } else {
    headers['Host'] = value;
  }
};

export const applyIpv6ZoneSupport = (config: any, rawUrl?: string): void => {
  const sourceUrl = rawUrl || config?.url;
  if (!config || typeof sourceUrl !== 'string') {
    return;
  }

  const ipv6ZoneInfo = parseIpv6ZoneUrl(sourceUrl);
  if (!ipv6ZoneInfo.hasIpv6ZoneId || !ipv6ZoneInfo.ipv6HostWithZone) {
    return;
  }

  let normalizedIpv6Host = '';
  try {
    normalizedIpv6Host = normalizeHost(new URL(ipv6ZoneInfo.normalizedUrl).hostname);
  } catch {
    return;
  }

  config.url = ipv6ZoneInfo.normalizedUrl;

  if (ipv6ZoneInfo.hostHeaderWithZone && !hasHostHeader(config.headers)) {
    setHostHeader(config.headers, ipv6ZoneInfo.hostHeaderWithZone);
  }

  config.httpAgent = getOrCreateZonedAgent(
    config.httpAgent,
    false,
    normalizedIpv6Host,
    ipv6ZoneInfo.ipv6HostWithZone
  );
  config.httpsAgent = getOrCreateZonedAgent(
    config.httpsAgent,
    true,
    normalizedIpv6Host,
    ipv6ZoneInfo.ipv6HostWithZone
  );
};

const makeAxiosInstance = (customRequestConfig?: AxiosRequestConfig) => {
  customRequestConfig = customRequestConfig || {};
  const axiosInstance = axios.create({
    ...baseRequestConfig,
    ...customRequestConfig,
    headers: {}
  });

  axiosInstance.interceptors.request.use((config: InternalAxiosRequestConfig) => {
    // Apply header deletions requested via req.deleteHeader() in pre-request scripts.
    const modConfig = config as ModifiedInternalAxiosRequestConfig;
    const headersToDelete = modConfig.__headersToDelete;
    if (headersToDelete && Array.isArray(headersToDelete)) {
      headersToDelete.forEach((headerName: string) => {
        const lower = headerName.toLowerCase();
        if (lower === 'host' || lower === 'connection') return;
        // Using set(name, null) rather than delete(): the axios http adapter guards its
        // own defaults (User-Agent, Accept-Encoding) with set(..., false) which only
        // skips writing when the key already exists. delete() removes the key entirely,
        // so the guard misses and the adapter re-adds the default. null keeps the key
        // present (blocking the guard) while toJSON() omits null values from the wire.
        config.headers.set(headerName, null);
      });
      delete modConfig.__headersToDelete;
    }

    applyIpv6ZoneSupport(config);

    const modifiedConfig: ModifiedInternalAxiosRequestConfig = {
      ...config,
      startTime: Date.now()
    };
    return modifiedConfig;
  });

  axiosInstance.interceptors.response.use((response: AxiosResponse) => {
    const config = response.config as ModifiedInternalAxiosRequestConfig;
    const startTime = config.startTime;
    const endTime = Date.now();
    const modifiedResponse: ModifiedAxiosResponse = {
      ...response,
      responseTime: endTime - startTime
    };
    return modifiedResponse;
  });

  addHttp2RetryInterceptor(axiosInstance);

  return axiosInstance;
};

export { makeAxiosInstance };
