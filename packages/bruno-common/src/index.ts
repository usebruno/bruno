export { mockDataFunctions, timeBasedDynamicVars } from './utils/faker-functions';
export { default as interpolate, interpolateObject } from './interpolate';
export { percentageToZoomLevel } from './zoom';
export {
  default as isRequestTagsIncluded,
  normalizeTags,
  getFolderTags,
  getOwnTags,
  getInheritedTagsFromTreePath,
  getInheritedTagSourcesFromTreePath,
  getEffectiveTags
} from './tags';
export type { TaggedTreeNode, InheritedTagSource } from './tags';
export { transformExampleStatusInCollection } from './example-status';
export { sortByNameThenSequence, resolveCollectionVersion } from './collection';
export { normalizeLineEndings } from './utils/string';
export { normalizeOpenApiSyncConfigs, AUTH_PLACEMENTS, REQUEST_NAME_SOURCES, DEFAULT_AUTH_PLACEMENT, DEFAULT_REQUEST_NAME_SOURCE } from './openapi-sync';

export { generateApiDocsHtml, getApiDocsFileName, filterRequestItemsByTags } from './api-docs';
export type {
  GenerateApiDocsOptions,
  ApiDocsDependencies,
  ApiDocsHtmlOptions,
  ApiDocsMetadata,
  DocsCollection,
  DocsOpenCollection,
  TaggedItem,
  NamedEnvironment
} from './api-docs';
export { HTTP_SCRIPT_KEYS, GRPC_SCRIPT_KEYS, SCRIPT_TYPES } from './scripts';

export {
  HttpVersionMode,
  HttpVersionSetting,
  HTTP_VERSION_MODES,
  HTTP_VERSION_SETTINGS,
  isHttpVersionMode,
  isHttpVersionSetting
} from './http-version';

export { buildHar } from './generate-code/har';
export type {
  BuildHarInput,
  BuildHarOutput,
  BrunoRequest,
  BrunoKV,
  BrunoBody,
  BrunoAuth,
  HarRequest,
  OAuth2CredentialRecord
} from './generate-code/har';

export {
  BRUNO_DEFAULT_HEADERS,
  getBrunoDefaultHeaders,
  getBrunoDefaultHeaderNames,
  applyOmitHeaders,
  shouldOmitConnection,
  refreshExplicitHeaderNames,
  getBrunoRuntimeUserAgent
} from './headers/default-headers';
export type {
  BrunoDefaultHeader,
  BrunoDefaultHeaderSource,
  BrunoHttpVersion,
  ApplyOmitHeadersResult,
  OmitHeadersOptions
} from './headers/default-headers';

export * as utils from './utils';
export * from './constants';
export {
  DEFAULT_PROXY_TARGET_PROTOCOLS,
  normalizeProxyTargetProtocols,
  isProxyEnabledForUrl,
  serializeProxyTargetProtocols
} from './proxy';
export type {
  ProxyTargetProtocols,
  NormalizedProxyTargetProtocols
} from './proxy';
