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


const wrappedZoneAgents = new WeakMap<object, Map<string, any>>();

const wrapAgentForIpv6Zone = (baseAgent: any, isHttps: boolean, ipv6HostWithZone: string) => {
  const agent = baseAgent || (isHttps ? new https.Agent({ keepAlive: true }) : new http.Agent({ keepAlive: true }));
  let zoneMap = wrappedZoneAgents.get(agent);
  if (!zoneMap) {
    zoneMap = new Map();
    wrappedZoneAgents.set(agent, zoneMap);
  }
  if (zoneMap.has(ipv6HostWithZone)) {
    return zoneMap.get(ipv6HostWithZone);
  }

  const zonedAgent = Object.create(agent);
  const origCreateConnection = agent.createConnection.bind(agent);
  zonedAgent.createConnection = (options: any, callback?: any) => {
    return origCreateConnection({ ...options, host: ipv6HostWithZone }, callback);
  };
  zoneMap.set(ipv6HostWithZone, zonedAgent);
  return zonedAgent;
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


    if (config.url) {
      const ipv6ZoneInfo = parseIpv6ZoneUrl(config.url);
      if (ipv6ZoneInfo.hasIpv6ZoneId && ipv6ZoneInfo.ipv6HostWithZone) {
        config.url = ipv6ZoneInfo.normalizedUrl;
        if (ipv6ZoneInfo.hostHeaderWithZone && !config.headers.has('Host')) {
          config.headers.set('Host', ipv6ZoneInfo.hostHeaderWithZone);
        }
        config.httpAgent = wrapAgentForIpv6Zone(config.httpAgent, false, ipv6ZoneInfo.ipv6HostWithZone);
        config.httpsAgent = wrapAgentForIpv6Zone(config.httpsAgent, true, ipv6ZoneInfo.ipv6HostWithZone);
      }
    }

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

  // retry a REFUSED_STREAM once.
  addHttp2RetryInterceptor(axiosInstance);

  return axiosInstance;
};

export {
  makeAxiosInstance
};
