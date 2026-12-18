const express = require('express');
const cors = require('cors');
const http = require('http');
const https = require('https');
const { v4: uuidv4 } = require('uuid');
const { isMockServerEnabled } = require('./is-enabled');
const { DEFAULT_MOCK_SERVER_PORT, LOCALHOST_IPV4, MAX_LOGGED_BODY_BYTES } = require('./constants');
const { buildRouteMapFromMockResponses, countRouteResponses } = require('./mock-response-routes');
const { evaluateRouteMatches } = require('./mock-rule-matcher');
const { getMockServerUid, resolveMockServerPathname } = require('./mock-server-store');
const { PORT_PROBE, isValidPort, probePort } = require('./port-probe');
const {
  RUN_ID_HEADER,
  RUN_PROBE_HEADER,
  claimRunState,
  describeRunLocation,
  listRunStates,
  removeRunState
} = require('./mock-run-state');

const MAX_LOG_ENTRIES = 500;
const LOG_FLUSH_MS = 300;
const MAX_AVAILABLE_ROUTES = 50;
const MAX_UNANSWERED_PORTS_TO_SKIP = 3;
const DEFAULT_CORS_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'HEAD'];

const collections = new Map();
const pendingLogBroadcasts = new Map();
let logFlushTimer = null;
const isolatedServers = new Map();
let _emitter = null;

const setEmitter = (emitter) => {
  _emitter = emitter;
};

const resolveMockServerLocation = (mockServerUid, location = {}) => {
  const running = collections.get(mockServerUid);
  if (running) {
    return {
      mockServerUid,
      sourceType: running.sourceType || 'collection',
      collectionPath: running.collectionPath,
      workspacePath: running.workspacePath
    };
  }

  return {
    mockServerUid,
    sourceType: location.sourceType,
    collectionPath: location.collectionPath,
    workspacePath: location.workspacePath
  };
};

const resolveRouteMap = (mockServerUid, location = {}) => {
  const running = collections.get(mockServerUid);
  if (running?.routeMap) {
    return running.routeMap;
  }

  const resolvedLocation = resolveMockServerLocation(mockServerUid, location);
  if (!resolvedLocation.mockServerUid || !resolvedLocation.workspacePath) {
    return new Map();
  }

  return buildRouteMapFromMockResponses(resolvedLocation);
};

const getRouteCounts = (mockServerUid, location = {}) => {
  try {
    const routeMap = resolveRouteMap(mockServerUid, location);
    return {
      routeCount: routeMap.size,
      exampleCount: countRouteResponses(routeMap)
    };
  } catch (err) {
    console.warn(`[MockServer] Could not count routes for ${mockServerUid}: ${err.message}`);
    return {
      routeCount: 0,
      exampleCount: 0
    };
  }
};

const getUsedPorts = () => {
  const ports = new Set();
  for (const { port } of isolatedServers.values()) {
    if (port) ports.add(port);
  }
  return ports;
};

const findMockServerUidOnPort = (port, mockServerUid = null) => {
  for (const [uid, isolated] of isolatedServers.entries()) {
    if (isolated.port === port && uid !== mockServerUid) {
      return uid;
    }
  }

  return null;
};

// Connect probe, not bind. On macOS, bind(127.0.0.1) can succeed while another
// process already holds *:port (e.g. OrbStack), so a bind check falsely reports free.
const isPortAvailable = async (port, host) => {
  const result = await probePort(host, port);
  return result !== PORT_PROBE.LISTENING;
};

const describeOtherProgramConflict = (port) => `Port ${port} is already in use by another program.`;

const describeOtherMockConflict = (port, name) => (
  name ? `Port ${port} is already used by mock server "${name}".` : `Port ${port} is already used by another mock server.`
);

const describeAlreadyRunning = (state) => (
  `Mock server "${state.name}" is already running (${describeRunLocation(state)}, port ${state.port}).`
);

const describePortHolder = (state, port) => (
  `Port ${port} is already used by mock server "${state.name}" (${describeRunLocation(state)}).`
);

const findPortHolder = async (port) => (
  (await listRunStates()).find((state) => state.port === port && state.pid !== process.pid)
);

const describeSystemPortConflict = async (port, mockServerUid) => {
  const holder = await findPortHolder(port);
  if (!holder) {
    return describeOtherProgramConflict(port);
  }
  if (mockServerUid && getMockServerUid(holder.mockFile) === mockServerUid) {
    return describeAlreadyRunning(holder);
  }
  return describePortHolder(holder, port);
};

const checkPortAvailable = async (port, { mockServerUid = null, additionalUsedPorts = [], host = LOCALHOST_IPV4 } = {}) => {
  const normalizedPort = Number(port);

  if (!isValidPort(normalizedPort)) {
    return { available: false, reason: 'invalid', message: 'Port must be between 1 and 65535.' };
  }

  const runningHolderUid = findMockServerUidOnPort(normalizedPort, mockServerUid);
  if (runningHolderUid) {
    const holderName = collections.get(runningHolderUid)?.collectionName;
    return { available: false, reason: 'bruno', message: describeOtherMockConflict(normalizedPort, holderName) };
  }

  if (additionalUsedPorts.some((usedPort) => Number(usedPort) === normalizedPort)) {
    return { available: false, reason: 'bruno-config', message: describeOtherMockConflict(normalizedPort) };
  }

  // Editing/saving settings for a running mock: the connect probe would see our own listener.
  if (mockServerUid && isolatedServers.get(mockServerUid)?.port === normalizedPort) {
    return { available: true, reason: null };
  }

  if (!(await isPortAvailable(normalizedPort, host))) {
    return { available: false, reason: 'system', message: await describeSystemPortConflict(normalizedPort, mockServerUid) };
  }

  return { available: true, reason: null };
};

const createPortInUseError = (message) => {
  const error = new Error(message);
  error.code = 'PORT_IN_USE';
  return error;
};

const assertIsolatedPortAvailable = async (requestedPort, mockServerUid, host) => {
  const port = Number(requestedPort) || DEFAULT_MOCK_SERVER_PORT;
  const result = await checkPortAvailable(port, { mockServerUid, host });

  if (!result.available) {
    throw result.reason === 'invalid' ? new Error(result.message) : createPortInUseError(result.message);
  }

  return port;
};

const suggestPort = async (startPort = DEFAULT_MOCK_SERVER_PORT, { additionalUsedPorts = [], host = LOCALHOST_IPV4 } = {}) => {
  const used = getUsedPorts();
  for (const port of additionalUsedPorts) {
    const normalizedPort = Number(port);
    if (normalizedPort >= 1 && normalizedPort <= 65535) {
      used.add(normalizedPort);
    }
  }

  let port = Number(startPort) || DEFAULT_MOCK_SERVER_PORT;
  let unansweredPortsSkipped = 0;

  for (;;) {
    if (!used.has(port)) {
      const result = await probePort(host, port);
      const isSkippedAsUnanswered = result === PORT_PROBE.TIMED_OUT && unansweredPortsSkipped < MAX_UNANSWERED_PORTS_TO_SKIP;
      if (result !== PORT_PROBE.LISTENING && !isSkippedAsUnanswered) {
        return port;
      }
      if (isSkippedAsUnanswered) {
        unansweredPortsSkipped += 1;
      }
    }

    port += 1;
    if (port > 65535) {
      throw new Error('No available ports found for the mock server.');
    }
  }
};

const emit = (channel, data) => {
  if (_emitter) {
    _emitter(channel, data);
  }
};

const emitStatusChanged = (mockServerUid, status) => {
  emit('main:mock-server-status-changed', { mockServerUid, ...status });
};

const setCollectionRouteMap = (collection, routeMap) => {
  collection.routeMap = routeMap;
  collection.sortedRouteKeys = Array.from(routeMap.keys()).sort();
};

const getAvailableRoutes = (collection) => (
  collection.sortedRouteKeys?.slice(0, MAX_AVAILABLE_ROUTES)
  || Array.from(collection.routeMap.keys()).sort().slice(0, MAX_AVAILABLE_ROUTES)
);

const flushLogBroadcasts = () => {
  clearTimeout(logFlushTimer);
  logFlushTimer = null;

  for (const [mockServerUid, entries] of pendingLogBroadcasts) {
    if (!entries.length) {
      continue;
    }

    emit('main:mock-server-request-log-batch', {
      mockServerUid,
      entries: [...entries]
    });
  }

  pendingLogBroadcasts.clear();
};

const scheduleLogFlush = () => {
  if (logFlushTimer) {
    return;
  }

  logFlushTimer = setTimeout(flushLogBroadcasts, LOG_FLUSH_MS);
};

const queueLogBroadcast = (mockServerUid, entry) => {
  const pending = pendingLogBroadcasts.get(mockServerUid) || [];
  pending.push(entry);
  pendingLogBroadcasts.set(mockServerUid, pending);
  scheduleLogFlush();
};

const decodeSegment = (segment) => {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
};

const matchParameterizedRoute = (routeSegments, reqSegments) => {
  if (routeSegments.length !== reqSegments.length) {
    return null;
  }

  const params = {};
  for (let i = 0; i < routeSegments.length; i += 1) {
    const segment = routeSegments[i];
    if (segment.startsWith(':')) {
      params[segment.slice(1)] = decodeSegment(reqSegments[i]);
    } else if (segment !== reqSegments[i]) {
      return null;
    }
  }

  return params;
};

// Param positions of a route, e.g. /users/:id/posts -> "010". Two routes with the same
// shape are the same endpoint written with different param names.
const routeShapeOf = (routeSegments) => routeSegments.map((segment) => (segment.startsWith(':') ? '1' : '0')).join('');

const findParameterizedMatches = (routeMap, method, reqPath) => {
  const reqSegments = reqPath.split('/');
  const matches = [];

  for (const [routeKey, examples] of routeMap) {
    const [routeMethod, ...pathParts] = routeKey.split(' ');
    if (routeMethod !== method) continue;

    const routeSegments = pathParts.join(' ').split('/');
    const params = matchParameterizedRoute(routeSegments, reqSegments);
    if (params) {
      matches.push({ examples, params, shape: routeShapeOf(routeSegments) });
    }
  }

  if (!matches.length) {
    return [];
  }

  // Shapes of matching routes have equal length, so the lowest one has a static segment
  // where the others first have a param: /users/:id wins over /:resource/:id.
  const [bestShape] = matches.map(({ shape }) => shape).sort();
  return matches
    .filter(({ shape }) => shape === bestShape)
    .map(({ examples, params }) => ({ examples, params }));
};

const findRouteMatches = (routeMap, method, reqPath) => {
  const exactExamples = routeMap.get(`${method} ${reqPath}`);
  if (exactExamples?.length) {
    return [{ examples: exactExamples, params: {} }];
  }

  return findParameterizedMatches(routeMap, method, reqPath);
};

const normalizePath = (reqPath) => {
  let p = reqPath || '/';
  if (p.length > 1 && p.endsWith('/')) p = p.slice(0, -1);
  return p;
};

const logRequest = (collection, mockServerUid, data) => {
  const entry = {
    uid: uuidv4(),
    timestamp: new Date().toISOString(),
    method: data.method,
    path: data.path,
    matched: data.matched,
    matchedMockResponseName: data.matchedMockResponseName || data.matchedExampleName || null,
    matchedSourceFile: data.matchedSourceFile || null,
    matchedResponseUid: data.matchedResponseUid || null,
    matchTrace: data.matchTrace || null,
    statusCode: data.statusCode,
    error: data.error || null,
    delay: data.delay || 0,
    duration: data.duration || 0
  };

  if (collection.logRequestDetails && data.req) {
    entry.request = {
      headers: { ...data.req.headers },
      query: { ...data.req.query },
      body: data.req.bodyByteLength > MAX_LOGGED_BODY_BYTES ? null : data.req.body ?? null,
      bodySize: data.req.bodyByteLength || 0
    };
  }

  if (collection.retainLog) {
    collection.requestLog.push(entry);
    if (collection.requestLog.length > MAX_LOG_ENTRIES) {
      collection.requestLog.shift();
    }
  }

  queueLogBroadcast(mockServerUid, entry);
};

const isCorsPreflight = (headers) => Boolean(headers.origin)
  && Boolean(headers['access-control-request-method']);

const respondToOptions = (collection, mockServerUid, { req, reqPath, startTime, matchTrace = null }, res) => {
  logRequest(collection, mockServerUid, {
    req,
    method: 'OPTIONS',
    path: reqPath,
    matched: true,
    matchedMockResponseName: isCorsPreflight(req.headers) ? 'CORS preflight' : 'Automatic OPTIONS response',
    matchTrace,
    statusCode: 204,
    duration: Date.now() - startTime
  });

  res.status(204).set('Content-Length', '0').end();
};

const handleRequest = (mockServerUid, req, res) => {
  const collection = collections.get(mockServerUid);
  if (!collection) {
    res.status(500).json({ error: 'Mock server state not found' });
    return;
  }

  const startTime = Date.now();
  const reqPath = normalizePath(req.path);
  const method = req.method.toUpperCase();
  const routeKey = `${method} ${reqPath}`;

  const routeMatches = findRouteMatches(collection.routeMap, method, reqPath);

  if (!routeMatches.length) {
    if (method === 'OPTIONS') {
      respondToOptions(collection, mockServerUid, { req, reqPath, startTime }, res);
      return;
    }

    logRequest(collection, mockServerUid, {
      req,
      method: req.method,
      path: reqPath,
      matched: false,
      matchedMockResponseName: null,
      matchTrace: {
        routeKey,
        failureReason: 'no_route',
        candidates: [],
        availableRoutes: getAvailableRoutes(collection)
      },
      statusCode: 404,
      duration: Date.now() - startTime
    });

    res.status(404).json({
      error: 'No mock response found',
      method: req.method,
      path: reqPath,
      hint: 'Create a mock response for this route',
      availableRoutes: getAvailableRoutes(collection)
    });
    return;
  }

  const { selected, trace } = evaluateRouteMatches(routeMatches, req);
  const matchTrace = { ...trace, routeKey };

  if (!selected) {
    if (method === 'OPTIONS') {
      respondToOptions(collection, mockServerUid, {
        req,
        reqPath,
        startTime,
        matchTrace: { ...matchTrace, failureReason: null }
      }, res);
      return;
    }

    logRequest(collection, mockServerUid, {
      req,
      method: req.method,
      path: reqPath,
      matched: false,
      matchedMockResponseName: null,
      matchTrace,
      statusCode: 404,
      duration: Date.now() - startTime
    });

    res.status(404).json({
      error: 'No matching mock response',
      method: req.method,
      path: reqPath,
      hint: 'Add or adjust mock response rules for this route',
      availableRoutes: getAvailableRoutes(collection)
    });
    return;
  }

  const delay = collection.globalDelay;

  const sendResponse = () => {
    const statusCode = selected.response.status || 200;
    const logEntry = {
      req,
      method: req.method,
      path: reqPath,
      matched: true,
      matchedMockResponseName: selected.responseName || selected.exampleName,
      matchedSourceFile: selected.sourceFile,
      matchedResponseUid: selected.responseUid || null,
      matchTrace,
      delay
    };

    try {
      for (const header of selected.response.headers) {
        if (!header.name || !header.value) continue;

        const name = header.name.toLowerCase();
        if (
          name === 'transfer-encoding'
          || name === 'content-length'
          || name === 'content-encoding'
          || name === 'connection'
        ) continue;

        res.setHeader(header.name, header.value);
      }

      if (!res.getHeader('content-type')) {
        const contentTypeMap = {
          json: 'application/json',
          xml: 'application/xml',
          text: 'text/plain',
          html: 'text/html'
        };
        res.setHeader('content-type', contentTypeMap[selected.response.body.type] || 'text/plain');
      }

      if (statusCode === 204) {
        res.status(204).end();
      } else {
        res.status(statusCode).send(selected.response.body.content || '');
      }
    } catch (err) {
      const message = err.message || 'Mock response failed';

      logRequest(collection, mockServerUid, {
        ...logEntry,
        statusCode: 500,
        error: message,
        duration: Date.now() - startTime
      });

      if (!res.headersSent) {
        res.status(500).json({ error: message });
      }

      return;
    }

    logRequest(collection, mockServerUid, {
      ...logEntry,
      statusCode,
      duration: Date.now() - startTime
    });
  };

  if (delay > 0) {
    setTimeout(() => {
      try {
        sendResponse();
      } catch (err) {
        if (!res.headersSent && !res.writableEnded && !res.destroyed) {
          res.status(500).json({ error: err.message || 'Mock response failed' });
        } else if (!res.writableEnded && !res.destroyed) {
          res.destroy();
        }
      }
    }, delay);
  } else {
    sendResponse();
  }
};

const recordBodyByteLength = (req, _res, buffer) => {
  req.bodyByteLength = buffer.length;
};

const answerRunProbe = (runId) => (req, res, next) => {
  if (req.headers[RUN_PROBE_HEADER] === undefined) {
    next();
    return;
  }
  res.set(RUN_ID_HEADER, runId).status(204).end();
};

const applyMockMiddleware = (app) => {
  app.use(cors((req, callback) => callback(null, {
    origin: '*',
    methods: req.headers['access-control-request-method'] || DEFAULT_CORS_METHODS,
    preflightContinue: true
  })));
  app.use(express.json({ limit: '10mb', verify: recordBodyByteLength }));
  app.use(express.text({ type: '*/*', limit: '10mb', verify: recordBodyByteLength }));
};

const tryMockRequest = ({ url, method = 'GET', headers = {}, body = null }) => new Promise((resolve, reject) => {
  let parsedUrl;

  try {
    parsedUrl = new URL(url);
  } catch (err) {
    reject(new Error('Invalid try URL'));
    return;
  }

  const transport = parsedUrl.protocol === 'https:' ? https : http;
  const payload = body === null || body === undefined
    ? null
    : (typeof body === 'string' ? body : JSON.stringify(body));
  const requestHeaders = { ...headers };

  if (payload && !requestHeaders['Content-Length'] && !requestHeaders['content-length']) {
    requestHeaders['Content-Length'] = Buffer.byteLength(payload);
  }

  const req = transport.request({
    hostname: parsedUrl.hostname === 'localhost' ? LOCALHOST_IPV4 : parsedUrl.hostname,
    port: parsedUrl.port || (parsedUrl.protocol === 'https:' ? 443 : 80),
    path: `${parsedUrl.pathname}${parsedUrl.search}`,
    method: method.toUpperCase(),
    headers: requestHeaders,
    timeout: 30000
  }, (res) => {
    const chunks = [];

    res.on('data', (chunk) => chunks.push(chunk));
    res.on('end', () => {
      resolve({
        status: res.statusCode,
        statusText: res.statusMessage,
        headers: res.headers,
        body: Buffer.concat(chunks).toString('utf8'),
        url
      });
    });
  });

  req.on('error', reject);
  req.on('timeout', () => req.destroy(new Error('Try request timed out')));

  if (payload) {
    req.write(payload);
  }

  req.end();
});

const listenOnPort = (app, port, host) => new Promise((resolve, reject) => {
  const server = app.listen(port, host, () => resolve(server));
  server.once('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      describeSystemPortConflict(port).then((message) => reject(createPortInUseError(message)), reject);
      return;
    }
    reject(err);
  });
});

const closeHttpServer = (httpServer) => new Promise((resolve) => {
  httpServer.close(resolve);

  const forceCloseTimeout = setTimeout(() => {
    httpServer.closeAllConnections();
  }, 3000);

  httpServer.on('close', () => clearTimeout(forceCloseTimeout));
});

const MOCK_SERVER_DISABLED_ERROR = 'Mock server might be disabled as a feature';

const findMockFile = (workspacePath, mockServerUid) => {
  try {
    return resolveMockServerPathname(workspacePath, mockServerUid);
  } catch (error) {
    console.warn(`[MockServer] Could not find the mock file for ${mockServerUid}, so it will not be listed as running: ${error.message}`);
    return null;
  }
};

const claimRunningMockServer = async (fields) => {
  try {
    return await claimRunState(fields);
  } catch (error) {
    console.warn(`[MockServer] Could not record the running mock server: ${error.message}`);
    return null;
  }
};

const createAlreadyRunningError = (holder) => {
  const error = new Error(describeAlreadyRunning(holder));
  error.code = 'ALREADY_RUNNING';
  return error;
};

const start = async ({
  mockServerUid,
  serverName,
  sourceType = 'collection',
  collectionPath,
  collectionName,
  brunoConfig,
  specPath,
  workspacePath,
  port = DEFAULT_MOCK_SERVER_PORT,
  host = LOCALHOST_IPV4,
  globalDelay = 0,
  logRequestDetails = false,
  retainLog = true,
  startedBy = null
}) => {
  if (!isMockServerEnabled()) {
    throw new Error(MOCK_SERVER_DISABLED_ERROR);
  }

  if (!mockServerUid) {
    throw new Error('Mock server id is required.');
  }

  if (collections.has(mockServerUid)) {
    await stop(mockServerUid);
  }

  const runStateFile = startedBy ? findMockFile(workspacePath, mockServerUid) : null;

  const routeMap = buildRouteMapFromMockResponses({
    mockServerUid,
    sourceType,
    collectionPath,
    workspacePath
  });

  let resolvedPort = Number(port) || DEFAULT_MOCK_SERVER_PORT;
  resolvedPort = await assertIsolatedPortAvailable(resolvedPort, mockServerUid, host);

  const runId = uuidv4();
  const app = express();
  app.use(answerRunProbe(runId));
  applyMockMiddleware(app);
  app.all('*', (req, res) => handleRequest(mockServerUid, req, res));

  const httpServer = await listenOnPort(app, resolvedPort, host);
  if (!isMockServerEnabled()) {
    await closeHttpServer(httpServer);
    throw new Error(MOCK_SERVER_DISABLED_ERROR);
  }

  if (runStateFile) {
    const holder = await claimRunningMockServer({
      mockFile: runStateFile,
      workspacePath,
      name: serverName || collectionName,
      pid: process.pid,
      port: resolvedPort,
      host,
      startedBy,
      runId
    });
    if (holder) {
      await closeHttpServer(httpServer);
      throw createAlreadyRunningError(holder);
    }
  }

  isolatedServers.set(mockServerUid, { httpServer, port: resolvedPort });

  const baseUrl = `http://localhost:${resolvedPort}`;

  const collectionState = {
    mockServerUid,
    sourceType,
    collectionPath,
    workspacePath,
    collectionName: serverName || collectionName,
    port: resolvedPort,
    baseUrl,
    routeMap: null,
    sortedRouteKeys: [],
    globalDelay,
    logRequestDetails,
    retainLog,
    specPath,
    runStateFile,
    requestLog: []
  };
  setCollectionRouteMap(collectionState, routeMap);
  collections.set(mockServerUid, collectionState);

  const routeCount = routeMap.size;
  const exampleCount = countRouteResponses(routeMap);

  emitStatusChanged(mockServerUid, {
    status: 'running',
    port: resolvedPort,
    baseUrl,
    routeCount,
    exampleCount,
    globalDelay
  });

  return {
    port: resolvedPort,
    baseUrl,
    routeCount,
    exampleCount
  };
};

const stop = async (mockServerUid) => {
  const collection = collections.get(mockServerUid);
  if (!collection) return;

  emitStatusChanged(mockServerUid, {
    status: 'stopping',
    port: collection.port,
    baseUrl: collection.baseUrl,
    routeCount: 0,
    exampleCount: 0,
    globalDelay: 0
  });

  const isolated = isolatedServers.get(mockServerUid);
  if (isolated?.httpServer) {
    await closeHttpServer(isolated.httpServer);
  }
  isolatedServers.delete(mockServerUid);
  flushLogBroadcasts();

  if (collection.runStateFile) {
    removeRunState(collection.runStateFile);
  }

  collections.delete(mockServerUid);

  emitStatusChanged(mockServerUid, {
    status: 'stopped',
    port: null,
    baseUrl: null,
    routeCount: 0,
    exampleCount: 0,
    globalDelay: 0
  });
};

const stopAll = async () => {
  const uids = Array.from(collections.keys());
  await Promise.all(uids.map((uid) => stop(uid)));
};

const getStatus = (mockServerUid, location = {}) => {
  const collection = collections.get(mockServerUid);
  if (!collection) {
    const counts = getRouteCounts(mockServerUid, location);
    return {
      status: 'stopped',
      port: null,
      baseUrl: null,
      routeCount: counts.routeCount,
      exampleCount: counts.exampleCount,
      globalDelay: 0
    };
  }

  return {
    status: 'running',
    port: collection.port,
    baseUrl: collection.baseUrl,
    routeCount: collection.routeMap.size,
    exampleCount: countRouteResponses(collection.routeMap),
    globalDelay: collection.globalDelay
  };
};

const refreshRoutes = async (mockServerUid, location = {}) => {
  const collection = collections.get(mockServerUid);
  const resolvedLocation = resolveMockServerLocation(mockServerUid, location);
  const routeMap = buildRouteMapFromMockResponses(resolvedLocation);

  if (collection) {
    setCollectionRouteMap(collection, routeMap);
  }

  return {
    routeCount: routeMap.size,
    exampleCount: countRouteResponses(routeMap)
  };
};

const getLog = (mockServerUid) => {
  const collection = collections.get(mockServerUid);
  return collection ? collection.requestLog : [];
};

const clearLog = (mockServerUid) => {
  const collection = collections.get(mockServerUid);
  if (collection) collection.requestLog = [];
};

const getRunningMockServerUids = () => Array.from(collections.keys());

const reloadRoutesFromStore = async (mockServerUid, location = {}) => {
  const collection = collections.get(mockServerUid);
  if (!collection) {
    return refreshRoutes(mockServerUid, location);
  }

  return refreshRoutes(mockServerUid, {
    sourceType: collection.sourceType,
    collectionPath: collection.collectionPath,
    workspacePath: collection.workspacePath
  });
};

module.exports = {
  setEmitter,
  isMockServerEnabled,
  start,
  stop,
  stopAll,
  getStatus,
  refreshRoutes,
  getLog,
  clearLog,
  suggestPort,
  checkPortAvailable,
  getRunningMockServerUids,
  reloadRoutesFromStore,
  tryMockRequest,
  findRouteMatches
};
