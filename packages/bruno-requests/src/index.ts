export {
  addDigestInterceptor,
  getOAuth2Token,
  createOAuth1Authorizer,
  computeBodyHash,
  applyOAuth1ToRequest,
  addEdgeGridInterceptor,
  handleNtlmRedirect
} from './auth';
export { GrpcClient, generateGrpcSampleMessage } from './grpc';
export { WsClient } from './ws/ws-client';
export { default as cookies } from './cookies';

export { getCACertificates } from './utils/ca-cert';
export { transformProxyConfig } from './utils/proxy-util';
export { default as createVaultClient, VaultError } from './utils/node-vault';
export type { VaultClient, VaultConfig, VaultRequestOptions } from './utils/node-vault';
export { getHttpHttpsAgents, resolveAgentsFromPac, PatchedHttpsProxyAgent } from './utils/http-https-agents';
export { initializeShellEnv, fetchShellEnv } from './utils/shell-env';
export { getOrCreateHttpsAgent, getOrCreateHttpAgent, clearAgentCache, getAgentCacheSize, applySecureContext } from './utils/agent-cache';
export { configureHybridTlsDefaults } from './utils/hybrid-key-exchange';
export { getPacResolver, clearPacCache } from './utils/pac-resolver';
export type { PacWrapper, GetPacResolverParams } from './utils/pac-resolver';

export * as scripting from './scripting';

export {
  makeAxiosInstance,
  applyIpv6ZoneSupport,
  getZonedSourceUrl,
  resolveZonedRedirectUrl,
  cleanupRedirectIpv6Metadata,
  getSystemProxy,
  getSentHeaders,
  applySentHeadersToRequest,
  applyOmitConnectionToAxiosConfig,
  readCurrentTime,
  measureTimeSince,
  startHop,
  completeHop,
  measureResponseTime
} from './network';

export {
  createHttp2Transport,
  acquireSession,
  closeAllSessions,
  getSessionCount,
  getSessionEntries,
  establishTlsConnection,
  buildHttp2RequestHeaders,
  getSessionKey,
  hasLiveSession,
  negotiateHttpVersion,
  clearAlpnCache,
  canUseHttp2,
  isProxyAgent,
  proxyKeyFor,
  redactProxyUri,
  buildProxyTlsOptions,
  connectThroughProxy,
  applyHttp2Transport,
  applyBasicAuthHeader,
  getHttp2RequestDetails,
  resolveHttpVersion,
  getCollectionHttpVersion,
  resolveRequestHttpVersion,
  resolveHttpVersionSource,
  getHttpVersionError,
  isRetryableHttp2Error,
  isReplayableBody,
  addHttp2RetryInterceptor,
  HTTP2_UNSUPPORTED_ERROR_CODES,
  isHttp2UnsupportedError
} from './utils/http2';
export type { CreateHttp2TransportParams, HttpVersionMode, ConnectTlsResult, PooledSession, HttpVersionDecision } from './utils/http2';
