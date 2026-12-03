import { isPlainObject } from 'lodash';
import { parseYml } from '../utils';
import { ensureString, isNonEmptyString } from '../../../utils';
import { toBrunoHttpHeaders } from '../common/headers';
import { toBrunoParams } from '../common/params';
import { toBrunoBody } from '../common/body';
import migrateV1ToV2, { isMockServerV1 } from './legacy/migrateV1ToV2';
import type {
  BrunoHttpMockRoute,
  BrunoMockOrigin,
  BrunoMockRoute,
  BrunoMockServer,
  BrunoMockServerSource
} from './types';

const LEGACY_OPERATOR_ALIASES: Record<string, string> = {
  regex: 'matches',
  not_equals: 'notEquals'
};

type UnknownRecord = Record<string, any>;

const asRecord = (value: unknown): UnknownRecord => (isPlainObject(value) ? (value as UnknownRecord) : {});

const emptyRequestBody = () => ({
  mode: 'none',
  json: null,
  text: null,
  xml: null,
  sparql: null,
  formUrlEncoded: null,
  multipartForm: null,
  graphql: null,
  file: null
});

const assertSupportedFormatVersion = (version: unknown): number => {
  const [major, minor] = isNonEmptyString(version) ? version.split('.').map(Number) : [NaN, NaN];

  if (major !== 2) {
    const error = new Error(
      Number.isFinite(major) && major > 2
        ? `Mock server file format ${version} was written by a newer version of Bruno`
        : 'Unsupported mock server file format'
    );
    (error as any).code = 'MOCK_SERVER_FORMAT_UNSUPPORTED';
    throw error;
  }

  return Number.isFinite(minor) ? minor : 0;
};

const toBrunoSource = (source: unknown): BrunoMockServerSource | null => {
  if (!isPlainObject(source)) {
    return null;
  }

  const { type, path, url } = source as UnknownRecord;

  if (type === 'opencollection' && isNonEmptyString(path)) {
    return { type: 'collection', path };
  }

  if (type === 'openapi' && isNonEmptyString(path) && url === undefined) {
    return { type: 'spec', path };
  }

  return { type: 'unsupported', raw: source as UnknownRecord };
};

const toBrunoDescription = (description: unknown): string => (
  typeof description === 'string' ? description : ensureString(asRecord(description).content)
);

const toBrunoOrigin = (origin: unknown): BrunoMockOrigin | undefined => {
  if (!isPlainObject(origin)) {
    return undefined;
  }

  const { type, request, example, operationId, path, method, response } = origin as UnknownRecord;

  if (type === 'opencollection') {
    if (!isNonEmptyString(request)) {
      return undefined;
    }

    return {
      type,
      request,
      ...(isNonEmptyString(example) ? { example } : {})
    };
  }

  if (type === 'openapi') {
    return {
      type,
      ...(isNonEmptyString(operationId) ? { operationId } : {}),
      ...(isNonEmptyString(path) ? { path } : {}),
      ...(isNonEmptyString(method) ? { method } : {}),
      ...(response !== undefined && response !== null && String(response).length ? { response: String(response) } : {}),
      ...(isNonEmptyString(example) ? { example } : {})
    };
  }
  return origin as BrunoMockOrigin;
};

const toBrunoRules = (match: unknown): BrunoHttpMockRoute['rules'] => {
  const { operation, conditions } = asRecord(match);

  return {
    operator: operation === 'any' ? 'OR' : 'AND',
    conditions: Array.isArray(conditions)
      ? conditions.map((condition) => {
          // `target` is the v1 name for `source`; a hand-edited v2 file may still use it.
          const { source, target, key, operator, value } = asRecord(condition);
          const normalizedOperator = ensureString(operator, 'equals');

          return {
            target: ensureString(source) || ensureString(target),
            key: ensureString(key),
            operator: LEGACY_OPERATOR_ALIASES[normalizedOperator] || normalizedOperator,
            value: value === undefined || value === null ? '' : String(value)
          };
        })
      : []
  };
};

const toBrunoHttpRoute = (route: UnknownRecord): BrunoHttpMockRoute => {
  const info = asRecord(route.info);
  const { request, response } = asRecord(route.http);
  const req = asRecord(request);
  const res = asRecord(response);
  const responseStatus = Number(res.status) || 200;
  const responseStatusText = ensureString(res.statusText);

  const brunoRoute: BrunoHttpMockRoute = {
    name: ensureString(info.name, 'Untitled Mock Response'),
    description: toBrunoDescription(info.description),
    request: {
      url: ensureString(req.url, '/'),
      method: ensureString(req.method, 'GET'),
      headers: toBrunoHttpHeaders(req.headers) || [],
      params: toBrunoParams(req.params) || [],
      body: toBrunoBody(req.body) || emptyRequestBody()
    },
    response: {
      status: responseStatus,
      statusText: responseStatusText === 'OK' && responseStatus !== 200 ? '' : responseStatusText,
      headers: toBrunoHttpHeaders(res.headers) || [],
      body: {
        type: ensureString(asRecord(res.body).type, 'json'),
        content: ensureString(asRecord(res.body).data)
      }
    },
    rules: toBrunoRules(route.match)
  };

  const origin = toBrunoOrigin(route.origin);
  if (origin) {
    brunoRoute.origin = origin;
  }

  if (isNonEmptyString(route.docs)) {
    brunoRoute.docs = route.docs;
  }

  return brunoRoute;
};

const isHttpRoute = (route: UnknownRecord) => {
  const type = asRecord(route.info).type;
  return type === 'http' || (type === undefined && isPlainObject(route.http));
};

const isAbsent = (value: unknown) => value === undefined || value === null;
const isOptionalObject = (value: unknown) => isAbsent(value) || isPlainObject(value);
const isOptionalObjectList = (value: unknown) => isAbsent(value) || (Array.isArray(value) && value.every((entry) => isPlainObject(entry)));

const hasWellFormedHttpParts = (route: UnknownRecord) => {
  const { http, match } = route;
  const { request, response } = asRecord(http);
  const req = asRecord(request);
  const res = asRecord(response);

  return isOptionalObject(http)
    && isOptionalObject(request)
    && isOptionalObject(response)
    && isOptionalObjectList(req.headers)
    && isOptionalObjectList(req.params)
    && isOptionalObject(req.body)
    && isOptionalObjectList(res.headers)
    && isOptionalObject(res.body)
    && isOptionalObject(match)
    && isOptionalObjectList(asRecord(match).conditions);
};

const toBrunoMockRoute = (route: UnknownRecord): BrunoMockRoute => {
  if (isHttpRoute(route) && hasWellFormedHttpParts(route)) {
    return toBrunoHttpRoute(route);
  }

  return {
    name: ensureString(asRecord(route.info).name, 'Untitled Mock Response'),
    raw: route
  };
};

const parseMockServer = (content: string): BrunoMockServer => {
  let parsed = parseYml(content);

  if (!isPlainObject(parsed)) {
    throw new Error('Invalid mock server file');
  }

  const isLegacyFormat = isMockServerV1(parsed);
  if (isLegacyFormat) {
    parsed = migrateV1ToV2(parsed);
  }

  const formatMinor = assertSupportedFormatVersion(parsed.mockserver ?? '2.0.0');

  const info = asRecord(parsed.info);
  const config = asRecord(parsed.config);

  const brunoMockServer: BrunoMockServer = {
    name: ensureString(info.name, 'Mock Server'),
    port: Number(config.port) || null,
    delay: Number(config.delay) || 0,
    source: toBrunoSource(config.source),
    routes: Array.isArray(parsed.routes)
      // An entry that isn't a route object is kept verbatim (never served) so a save doesn't lose it.
      ? parsed.routes.map((route: unknown) => (
          isPlainObject(route) ? toBrunoMockRoute(route as UnknownRecord) : { name: 'Untitled Mock Response', raw: route }
        ))
      : []
  };

  if (isNonEmptyString(info.summary)) {
    brunoMockServer.summary = info.summary;
  }

  if (isNonEmptyString(info.version)) {
    brunoMockServer.version = info.version;
  }

  if (isPlainObject(parsed.extensions)) {
    brunoMockServer.extensions = parsed.extensions;
  }

  if (formatMinor > 0) {
    brunoMockServer.newerFormatVersion = String(parsed.mockserver);
  }

  if (isLegacyFormat) {
    brunoMockServer.legacyFormat = true;
  }

  return brunoMockServer;
};

export default parseMockServer;
