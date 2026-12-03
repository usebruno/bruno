import { isPlainObject } from 'lodash';
import { isNonEmptyString } from '../../../../utils';

type UnknownRecord = Record<string, any>;

const asRecord = (value: unknown): UnknownRecord => (isPlainObject(value) ? (value as UnknownRecord) : {});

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
            const { target, ...rest } = asRecord(condition);
            return { ...rest, source: target };
          })
        : []
    },
    origin: migrateOrigin(copiedFrom)
  };
};

const hasV2Shape = (doc: UnknownRecord) => (
  doc.config !== undefined
  || (Array.isArray(doc.routes) && doc.routes.some((route: unknown) => {
    const { info, http, graphql } = asRecord(route);
    return isPlainObject(info) || http !== undefined || graphql !== undefined;
  }))
);

export const isMockServerV1 = (doc: UnknownRecord) => doc.mockserver === undefined && !hasV2Shape(doc);

const migrateV1ToV2 = (doc: UnknownRecord) => {
  const mock = asRecord(doc.mock);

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
