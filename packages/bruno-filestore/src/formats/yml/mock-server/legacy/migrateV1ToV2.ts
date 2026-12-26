import { isPlainObject } from 'lodash';
import { isNonEmptyString } from '../../../../utils';

type UnknownRecord = Record<string, any>;

const asRecord = (value: unknown): UnknownRecord => (isPlainObject(value) ? (value as UnknownRecord) : {});

const V1_OPERATOR_ALIASES: Record<string, string> = {
  regex: 'matches',
  not_equals: 'notEquals'
};

const V1_SOURCE_TYPES: Record<string, string> = {
  collection: 'opencollection',
  spec: 'openapi'
};

const migrateSource = (source: unknown) => {
  const { type, path } = asRecord(source);
  const v2Type = V1_SOURCE_TYPES[type];

  return v2Type && isNonEmptyString(path) ? { type: v2Type, path } : undefined;
};

const migrateOrigin = (copiedFrom: unknown) => {
  const { example, requestPath } = asRecord(copiedFrom);

  if (!isNonEmptyString(requestPath) || requestPath === 'openapi-spec') {
    return undefined;
  }

  return {
    type: 'opencollection',
    request: requestPath,
    ...(isNonEmptyString(example) ? { example } : {})
  };
};

const migrateRoute = (route: unknown) => {
  const { name, description, request, response, rules, copiedFrom } = asRecord(route);
  const { operator, conditions } = asRecord(rules);

  return {
    info: { name, description, type: 'http' },
    http: { request, response },
    match: {
      operation: operator === 'OR' ? 'any' : 'all',
      conditions: Array.isArray(conditions)
        ? conditions.map((condition) => {
            const { target, operator, ...rest } = asRecord(condition);
            return { ...rest, source: target, operator: V1_OPERATOR_ALIASES[operator] || operator };
          })
        : []
    },
    origin: migrateOrigin(copiedFrom)
  };
};

export const isMockServerV1 = (doc: UnknownRecord) => {
  const routes = Array.isArray(doc.routes) ? doc.routes.map(asRecord) : [];
  const hasV2Routes = routes.some(({ info, http, graphql }) => isPlainObject(info) || http !== undefined || graphql !== undefined);
  const hasV1Routes = routes.some(({ name, request, response, rules, copiedFrom }) => (
    [name, request, response, rules, copiedFrom].some((value) => value !== undefined)
  ));

  return doc.mockserver === undefined && !hasV2Routes && (hasV1Routes || isPlainObject(doc.mock));
};

const migrateV1ToV2 = (doc: UnknownRecord) => {
  // A hand-edited v1 file may carry its settings under v2's `config`; `mock` wins when both exist.
  const mock = asRecord(isPlainObject(doc.mock) ? doc.mock : doc.config);

  return {
    mockserver: '2.0.0',
    info: { name: asRecord(doc.info).name, type: 'mock' },
    config: {
      port: mock.port,
      delay: mock.delay,
      source: migrateSource(mock.source)
    },
    routes: Array.isArray(doc.routes) ? doc.routes.map(migrateRoute) : []
  };
};

export default migrateV1ToV2;
