const { extractMockRoutePath } = require('@usebruno/common').utils;
const { listMockResponses } = require('./mock-server-store');
const { activeConditions } = require('./mock-rule-matcher');

const extractRoutePath = extractMockRoutePath;

const normalizeMockResponseEntry = (response) => ({
  status: Number(response?.status) || 200,
  statusText: response?.statusText || '',
  headers: (response?.headers || [])
    .filter((header) => header.enabled !== false && header.name)
    .map((header) => ({
      name: header.name,
      value: header.value
    })),
  body: {
    type: response?.body?.type || 'text',
    content: response?.body?.content || ''
  }
});

const buildRouteMapFromMockResponses = ({ mockServerUid, workspacePath }) => {
  const routeMap = new Map();

  // A missing mock server file (deleted or not yet created) yields no routes
  // rather than failing status/refresh calls that race a deletion. Any other
  // failure (malformed yaml, unreadable file) propagates so a refresh never
  // silently wipes a running server's routes.
  let responses = [];
  try {
    responses = listMockResponses({ mockServerUid, workspacePath });
  } catch (err) {
    if (err.code !== 'MOCK_SERVER_NOT_FOUND') {
      throw err;
    }

    console.warn(`[MockServer] Could not load mock responses for ${mockServerUid}: ${err.message}`);
  }

  for (const mockResponse of responses) {
    if (mockResponse.raw !== undefined) {
      continue;
    }

    const method = (mockResponse.request?.method || 'GET').toUpperCase();
    const routePath = extractRoutePath(mockResponse.request?.url);

    if (!routePath) {
      continue;
    }

    const routeKey = `${method} ${routePath}`;

    if (!routeMap.has(routeKey)) {
      routeMap.set(routeKey, []);
    }

    routeMap.get(routeKey).push({
      responseUid: mockResponse.uid,
      responseName: mockResponse.name || 'Mock Response',
      sourceFile: 'mock-response',
      rules: mockResponse.rules || { operator: 'AND', conditions: [] },
      response: normalizeMockResponseEntry(mockResponse.response)
    });
  }

  return routeMap;
};

const countRouteResponses = (routeMap) => {
  let count = 0;
  for (const responses of routeMap.values()) {
    count += responses.length;
  }
  return count;
};

const routeMapToRouteTable = (routeMap) => {
  const routes = [];

  for (const [routeKey, responses] of routeMap) {
    const [method, ...pathParts] = routeKey.split(' ');
    routes.push({
      method,
      path: pathParts.join(' '),
      responseCount: responses.length,
      responses: responses.map((entry) => ({
        uid: entry.responseUid,
        name: entry.responseName,
        status: entry.response.status,
        sourceFile: entry.sourceFile
      })),
      // The response served when no rule matches: the first one without conditions, as the matcher picks it.
      defaultResponseUid: responses.find((entry) => !activeConditions(entry.rules).length)?.responseUid || null
    });
  }

  return routes.sort((left, right) => (
    `${left.method} ${left.path}`.localeCompare(`${right.method} ${right.path}`)
  ));
};

module.exports = {
  buildRouteMapFromMockResponses,
  countRouteResponses,
  extractRoutePath,
  routeMapToRouteTable
};
