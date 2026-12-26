import { isPlainObject } from 'lodash';
import { parseYml } from '../utils';
import { ensureString, isNonEmptyString } from '../../../utils';
import { toBrunoHttpHeaders } from '../common/headers';
import { toBrunoParams } from '../common/params';
import { toBrunoBody } from '../common/body';
import migrateV1ToV2, { isMockServerV1 } from './legacy/migrateV1ToV2';
import type { BrunoHttpMockRoute, BrunoMockRoute, BrunoMockServer, BrunoMockServerSource } from './types';

type UnknownRecord = Record<string, any>;

const asRecord = (value: unknown): UnknownRecord => (isPlainObject(value) ? (value as UnknownRecord) : {});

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

const toBrunoRules = (match: unknown): BrunoHttpMockRoute['rules'] => {
  const { operation, conditions } = asRecord(match);

  return {
    operator: operation === 'any' ? 'OR' : 'AND',
    conditions: Array.isArray(conditions)
      ? conditions.map((condition) => {
          // `target` is the v1 name for `source`; a hand-edited v2 file may still use it.
          const { source, target, key, operator, value } = asRecord(condition);

          return {
            target: ensureString(source) || ensureString(target),
            key: ensureString(key),
            operator: ensureString(operator, 'equals'),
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
      body: toBrunoBody(req.body)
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

  if (isPlainObject(route.origin)) {
    brunoRoute.origin = route.origin;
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

// The shared body mapper calls `.map` on `data` for these types, so anything but a list would throw.
const LIST_BODY_TYPES = ['form-urlencoded', 'multipart-form', 'file'];
const TEXT_BODY_TYPES = ['json', 'text', 'xml', 'sparql'];
const isOptionalText = (value: unknown) => isAbsent(value) || typeof value !== 'object';
const hasWellFormedBodyData = (body: UnknownRecord) => {
  if (LIST_BODY_TYPES.includes(body.type)) {
    return isOptionalObjectList(body.data);
  }

  return !TEXT_BODY_TYPES.includes(body.type) || isOptionalText(body.data);
};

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
    && hasWellFormedBodyData(asRecord(req.body))
    && isOptionalObjectList(res.headers)
    && isOptionalObject(res.body)
    && isOptionalText(asRecord(res.body).data)
    && isOptionalObject(match)
    && isOptionalObjectList(asRecord(match).conditions);
};

const toBrunoMockRoute = (route: unknown): BrunoMockRoute => {
  if (isPlainObject(route) && isHttpRoute(route as UnknownRecord) && hasWellFormedHttpParts(route as UnknownRecord)) {
    return toBrunoHttpRoute(route as UnknownRecord);
  }

  return { name: ensureString(asRecord(asRecord(route).info).name, 'Untitled Mock Response'), raw: route };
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
    routes: Array.isArray(parsed.routes) ? parsed.routes.map(toBrunoMockRoute) : []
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
