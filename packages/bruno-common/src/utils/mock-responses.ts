import { extractMockRoutePath, getMockResponseRouteKey } from './url';

interface MockKeyValue {
  [key: string]: unknown;
}

interface CollectionExampleSource {
  name?: string;
  description?: string;
  request?: {
    url?: string;
    method?: string;
    headers?: MockKeyValue[];
    params?: MockKeyValue[];
    body?: MockKeyValue;
  } | null;
  response?: {
    status?: number | string;
    statusText?: string;
    headers?: MockKeyValue[];
    body?: {
      type?: string;
      content?: string;
    } | null;
  } | null;
}

interface CollectionItemSource {
  type?: string;
  pathname?: string;
  request?: {
    url?: string;
    method?: string;
  } | null;
  examples?: CollectionExampleSource[];
  items?: CollectionItemSource[];
}

interface MockResponseRecord {
  uid?: string;
  name?: string;
  origin?: {
    type?: string;
    request?: string;
    example?: string;
  } | null;
  raw?: unknown;
  request?: {
    method?: string;
    url?: string;
  } | null;
  response?: {
    status?: number | string;
  } | null;
  rules?: unknown;
  [key: string]: unknown;
}

interface CollectionExampleEntry {
  item: CollectionItemSource;
  example: CollectionExampleSource;
}

const copyExampleToMockResponse = (example: CollectionExampleSource, parentRequest?: CollectionItemSource | null) => ({
  name: `${example.name || 'Example'} (mock)`,
  description: example.description || '',
  ...(parentRequest?.pathname
    ? {
        origin: {
          type: 'opencollection',
          request: parentRequest.pathname,
          ...(example.name ? { example: example.name } : {})
        }
      }
    : {}),
  request: {
    url: extractMockRoutePath(example.request?.url || parentRequest?.request?.url || '/'),
    method: (example.request?.method || parentRequest?.request?.method || 'GET').toUpperCase(),
    headers: example.request?.headers || [],
    params: example.request?.params || [],
    body: example.request?.body || { mode: 'none' }
  },
  response: {
    status: Number(example.response?.status) || 200,
    statusText: example.response?.statusText || '',
    headers: example.response?.headers || [],
    body: {
      type: example.response?.body?.type || 'json',
      content: example.response?.body?.content || ''
    }
  },
  rules: {
    operator: 'AND',
    conditions: []
  }
});

const getMockResponseMergeKey = (response: MockResponseRecord) => {
  const { type, request, example } = response?.origin || {};

  return type === 'opencollection' && request && example
    ? `example::${request}::${example}`
    : getMockResponseRouteKey(response);
};

const mergeMockResponsesByRouteKey = <T extends MockResponseRecord>(
  existingResponses: T[] = [],
  nextResponses: T[] = [],
  { keepExistingName = false } = {}
): T[] => {
  const responses = [...existingResponses];
  const indexByRouteKey = new Map(
    responses.flatMap((response, index): [string, number][] => (
      response.raw === undefined ? [[getMockResponseMergeKey(response), index]] : []
    ))
  );

  for (const nextResponse of nextResponses) {
    const routeKey = getMockResponseMergeKey(nextResponse);
    const existingIndex = indexByRouteKey.get(routeKey);

    if (existingIndex !== undefined) {
      const existing = responses[existingIndex];
      responses[existingIndex] = {
        ...existing,
        ...nextResponse,
        uid: existing.uid,
        name: keepExistingName ? existing.name : nextResponse.name,
        rules: existing.rules
      };
      continue;
    }

    indexByRouteKey.set(routeKey, responses.length);
    responses.push(nextResponse);
  }

  return responses;
};

const syncMockResponsesFromExamples = (existingResponses: MockResponseRecord[] = [], exampleEntries: CollectionExampleEntry[] = []) => (
  mergeMockResponsesByRouteKey(
    existingResponses,
    exampleEntries.map(({ item, example }) => copyExampleToMockResponse(example, item) as MockResponseRecord),
    { keepExistingName: false }
  )
);

const syncMockResponsesFromSpec = (existingResponses: MockResponseRecord[] = [], specResponses: MockResponseRecord[] = []) => (
  mergeMockResponsesByRouteKey(existingResponses, specResponses, {
    keepExistingName: true
  })
);

const collectCollectionExamples = (collection?: { items?: CollectionItemSource[] } | null): CollectionExampleEntry[] => {
  const examples: CollectionExampleEntry[] = [];

  const walk = (items: CollectionItemSource[] = []) => {
    for (const item of items) {
      if (item.type === 'http-request' && item.examples?.length) {
        for (const example of item.examples) {
          examples.push({
            item,
            example
          });
        }
      }

      if (item.items?.length) {
        walk(item.items);
      }
    }
  };

  walk(collection?.items || []);
  return examples;
};

export {
  collectCollectionExamples,
  copyExampleToMockResponse,
  getMockResponseMergeKey,
  syncMockResponsesFromExamples,
  syncMockResponsesFromSpec
};
