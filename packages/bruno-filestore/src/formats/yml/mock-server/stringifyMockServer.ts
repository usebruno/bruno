import { stringifyYml } from '../utils';
import { isNonEmptyString } from '../../../utils';
import { toOpenCollectionHttpHeaders } from '../common/headers';
import { toOpenCollectionParams } from '../common/params';
import { toOpenCollectionBody } from '../common/body';
import type {
  BrunoHttpMockRoute,
  BrunoMockRoute,
  BrunoMockServer,
  BrunoMockServerSource,
  HttpRoute,
  MockMatch,
  MockOrigin,
  MockRoute,
  MockServerFile,
  MockServerSource
} from './types';

const MOCK_SERVER_FORMAT_VERSION = '2.0.0';

const toFileSource = (source: BrunoMockServerSource | null): MockServerSource | undefined => {
  if (!source) {
    return undefined;
  }

  if (source.type === 'unsupported') {
    return source.raw as unknown as MockServerSource;
  }

  if (!source.path) {
    return undefined;
  }

  return source.type === 'collection'
    ? { type: 'opencollection', path: source.path }
    : { type: 'openapi', path: source.path };
};

const toFileMatch = (rules: BrunoHttpMockRoute['rules'] | undefined): MockMatch | undefined => {
  const conditions = (rules?.conditions || []).filter((condition) => isNonEmptyString(condition.target));

  if (!conditions.length) {
    return undefined;
  }

  return {
    operation: rules?.operator === 'OR' ? 'any' : 'all',
    conditions: conditions.map((condition) => ({
      source: condition.target,
      ...(condition.key ? { key: condition.key } : {}),
      operator: condition.operator || 'equals',
      ...(condition.value ? { value: condition.value } : {})
    }))
  };
};

const toFileHttpRoute = (route: BrunoHttpMockRoute): HttpRoute => {
  const fileRoute: HttpRoute = {
    info: {
      name: route.name || 'Untitled Mock Response',
      ...(isNonEmptyString(route.description) ? { description: route.description } : {}),
      type: 'http'
    },
    http: {
      request: {
        method: route.request?.method || 'GET',
        url: route.request?.url || '/'
      },
      response: {
        status: Number(route.response?.status) || 200
      }
    }
  };

  const { request, response } = fileRoute.http;

  const requestHeaders = toOpenCollectionHttpHeaders(route.request?.headers);
  if (requestHeaders) {
    request.headers = requestHeaders;
  }

  const requestParams = toOpenCollectionParams(route.request?.params);
  if (requestParams) {
    request.params = requestParams;
  }

  const requestBody = toOpenCollectionBody(route.request?.body);
  if (requestBody !== undefined && !Array.isArray(requestBody)) {
    // The shared body mapper omits `data` for an empty form/multipart/file body; the mock schema requires it.
    request.body = 'data' in requestBody ? requestBody : Object.assign(requestBody, { data: [] });
  }

  if (isNonEmptyString(route.response?.statusText)) {
    response.statusText = route.response.statusText;
  }

  if (route.response?.headers?.length) {
    response.headers = route.response.headers.map((header) => ({
      name: header.name || '',
      value: header.value || '',
      ...(header.enabled === false ? { disabled: true } : {})
    }));
  }

  const responseBody = route.response?.body;
  if (responseBody && responseBody.type) {
    const content = responseBody.content;
    response.body = {
      type: responseBody.type,
      data: typeof content === 'string' ? content : JSON.stringify(content, null, 2)
    };
  }

  const match = toFileMatch(route.rules);
  if (match) {
    fileRoute.match = match;
  }

  if (route.origin) {
    fileRoute.origin = route.origin as MockOrigin;
  }

  if (isNonEmptyString(route.docs)) {
    fileRoute.docs = route.docs;
  }

  return fileRoute;
};

const toFileRoute = (route: BrunoMockRoute): MockRoute => (
  'raw' in route ? route.raw : toFileHttpRoute(route)
);

const stringifyMockServer = (mockServer: BrunoMockServer): string => {
  try {
    const file: MockServerFile = {
      mockserver: MOCK_SERVER_FORMAT_VERSION,
      info: {
        name: mockServer.name && mockServer.name.trim().length ? mockServer.name : 'Mock Server',
        ...(isNonEmptyString(mockServer.summary) ? { summary: mockServer.summary } : {}),
        ...(isNonEmptyString(mockServer.version) ? { version: mockServer.version } : {}),
        type: 'mock'
      },
      config: {
        port: Number(mockServer.port) || 4000
      }
    };

    const delay = Number(mockServer.delay);
    if (delay > 0) {
      file.config.delay = delay;
    }

    const source = toFileSource(mockServer.source);
    if (source) {
      file.config.source = source;
    }

    if (mockServer.routes?.length) {
      file.routes = mockServer.routes.map(toFileRoute);
    }

    if (mockServer.extensions && Object.keys(mockServer.extensions).length) {
      file.extensions = mockServer.extensions;
    }

    return stringifyYml(file);
  } catch (error) {
    console.error('Error stringifying mock server:', error);
    throw error;
  }
};

export default stringifyMockServer;
