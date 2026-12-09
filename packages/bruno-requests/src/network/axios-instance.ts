import { default as axios, AxiosRequestConfig, AxiosRequestHeaders, AxiosResponse, InternalAxiosRequestConfig } from 'axios';
import http from 'node:http';
import https from 'node:https';
import URL from 'node:url';
import { parseIpv6ZoneUrl, Ipv6ZoneUrlInfo } from '@usebruno/common/utils';
import { addHttp2RetryInterceptor } from '../utils/http2';

type ModifiedInternalAxiosRequestConfig = InternalAxiosRequestConfig & {
  startTime: number;
  __headersToDelete?: string[];
  __ipv6ZoneInfo?: Ipv6ZoneUrlInfo;
  __ipv6ZonedOrigin?: string;
  __generatedIpv6HostHeader?: boolean;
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

const deleteHostHeader = (headers: any): void => {
  if (!headers) return;
  if (typeof headers.delete === 'function') {
    headers.delete('Host');
  } else {
    Object.keys(headers).forEach((k) => {
      if (k.toLowerCase() === 'host') {
        delete headers[k];
      }
    });
  }
};

export const getZonedSourceUrl = (config: any): string => {
  const rawUrl = config?.url;
  if (typeof rawUrl !== 'string' || !config?.__ipv6ZonedOrigin) {
    return rawUrl;
  }
  try {
    const parsed = new globalThis.URL(rawUrl);
    return `${config.__ipv6ZonedOrigin}${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return rawUrl;
  }
};

export const applyIpv6ZoneSupport = (config: any, rawUrl?: string): void => {
  if (!config) {
    return;
  }

  // Clear previously auto-generated zoned Host header before evaluating current hop URL
  if (config.__generatedIpv6HostHeader) {
    deleteHostHeader(config.headers);
    delete config.__generatedIpv6HostHeader;
  }

  const sourceUrl = rawUrl || config.url;
  if (typeof sourceUrl !== 'string') {
    delete config.__ipv6ZoneInfo;
    delete config.__ipv6ZonedOrigin;
    return;
  }

  let ipv6ZoneInfo = parseIpv6ZoneUrl(sourceUrl);
  // Preserve zone metadata on same-request retries (e.g., HTTP/2 REFUSED_STREAM) where config.url was already normalized
  if (!ipv6ZoneInfo.hasIpv6ZoneId && !rawUrl && config.__ipv6ZoneInfo?.hasIpv6ZoneId && config.__ipv6ZoneInfo.normalizedUrl === sourceUrl) {
    ipv6ZoneInfo = config.__ipv6ZoneInfo;
  }

  if (!ipv6ZoneInfo.hasIpv6ZoneId || !ipv6ZoneInfo.ipv6HostWithZone) {
    delete config.__ipv6ZoneInfo;
    delete config.__ipv6ZonedOrigin;
    return;
  }

  let parsedNormalized: globalThis.URL;
  try {
    parsedNormalized = new globalThis.URL(ipv6ZoneInfo.normalizedUrl);
  } catch {
    delete config.__ipv6ZoneInfo;
    delete config.__ipv6ZonedOrigin;
    return;
  }

  const normalizedIpv6Host = normalizeHost(parsedNormalized.hostname);
  const zonedAuthority = ipv6ZoneInfo.hostHeaderWithZone;

  config.url = ipv6ZoneInfo.normalizedUrl;
  config.__ipv6ZoneInfo = ipv6ZoneInfo;
  config.__ipv6ZonedOrigin = zonedAuthority ? `${parsedNormalized.protocol}//${zonedAuthority}` : undefined;

  if (ipv6ZoneInfo.hostHeaderWithZone && !hasHostHeader(config.headers)) {
    setHostHeader(config.headers, ipv6ZoneInfo.hostHeaderWithZone);
    config.__generatedIpv6HostHeader = true;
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

export const resolveZonedRedirectUrl = (errorConfig: any, locationHeader: string): string => {
  const baseUrl = errorConfig?.url || '';
  if (!locationHeader || /^https?:\/\//i.test(locationHeader)) {
    return locationHeader;
  }

  const resolvedNormalized = URL.resolve(baseUrl, locationHeader);
  const zonedOrigin = errorConfig?.__ipv6ZonedOrigin;
  if (!zonedOrigin) {
    return resolvedNormalized;
  }

  try {
    const parsedResolved = new globalThis.URL(resolvedNormalized);
    const parsedBase = new globalThis.URL(baseUrl);
    if (parsedResolved.origin === parsedBase.origin) {
      return `${zonedOrigin}${parsedResolved.pathname}${parsedResolved.search}${parsedResolved.hash}`;
    }
  } catch {
    // Fall back to resolvedNormalized if URL parsing fails
  }

  return resolvedNormalized;
};

export const cleanupRedirectIpv6Metadata = (requestConfig: any): void => {
  if (!requestConfig) return;
  if (requestConfig.__generatedIpv6HostHeader) {
    deleteHostHeader(requestConfig.headers);
    delete requestConfig.__generatedIpv6HostHeader;
  }
  delete requestConfig.__ipv6ZoneInfo;
  delete requestConfig.__ipv6ZonedOrigin;
};

const makeAxiosInstance = (customRequestConfig?: AxiosRequestConfig) => {
  customRequestConfig = customRequestConfig || {};
  const axiosInstance = axios.create({
    ...baseRequestConfig,
    ...customRequestConfig,
    headers: {}
  });

  axiosInstance.interceptors.request.use((config: InternalAxiosRequestConfig) => {
    const modConfig = config as ModifiedInternalAxiosRequestConfig;
    const headersToDelete = modConfig.__headersToDelete;
    if (headersToDelete && Array.isArray(headersToDelete)) {
      headersToDelete.forEach((headerName: string) => {
        const lower = headerName.toLowerCase();
        if (lower === 'host' || lower === 'connection') return;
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
