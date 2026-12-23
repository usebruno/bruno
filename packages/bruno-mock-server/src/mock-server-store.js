const path = require('path');
const fs = require('fs');
const { parseMockServer, stringifyMockServer } = require('@usebruno/filestore');
const { generateUidBasedOnHash, getMockResponseRouteKey, sanitizeName, validateName } = require('@usebruno/common').utils;

const { DEFAULT_MOCK_SERVER_PORT } = require('./constants');
const DEFAULT_MOCK_SERVER_NAME = 'Mock Server';

const fileCache = new Map();
const routeUidsByFile = new Map();

const ensureDir = (dirPath) => {
  fs.mkdirSync(dirPath, { recursive: true });
};

const getMocksDirPath = (workspacePath) => {
  if (!workspacePath) {
    throw new Error('Workspace path is required.');
  }

  return path.join(workspacePath, 'mocks');
};

const getMockServerUid = (pathname) => generateUidBasedOnHash(pathname);

const getWorkspacePathFromMockFile = (pathname) => path.dirname(path.dirname(pathname));

const toAbsoluteCollectionPath = (workspacePath, collectionPath) => path.resolve(workspacePath, collectionPath.replace(/\\/g, '/'));

const toStoredCollectionPath = (workspacePath, collectionPath) => {
  const relativePath = path.relative(workspacePath, collectionPath);
  if (path.isAbsolute(relativePath) || relativePath.split(path.sep).filter((segment) => segment === '..').length > 2) {
    return collectionPath.replace(/\\/g, '/');
  }

  return relativePath.replace(/\\/g, '/') || '.';
};

const getRouteUidMap = (pathname) => {
  if (!routeUidsByFile.has(pathname)) {
    routeUidsByFile.set(pathname, new Map());
  }

  return routeUidsByFile.get(pathname);
};

const routeNameKey = (name, occurrence) => {
  const normalized = (name || '').trim().toLowerCase();
  return occurrence > 1 ? `${normalized}#${occurrence}` : normalized;
};

const resolveRouteUid = (pathname, nameKey) => {
  const uidMap = getRouteUidMap(pathname);

  if (!uidMap.has(nameKey)) {
    // A renamed route keeps the uid hashed from its old name; salt so a new route under that old name can't reuse it.
    const taken = new Set(uidMap.values());
    let uid = generateUidBasedOnHash(`${pathname}::route::${nameKey}`);
    for (let salt = 1; taken.has(uid); salt += 1) {
      uid = generateUidBasedOnHash(`${pathname}::route::${nameKey}::${salt}`);
    }
    uidMap.set(nameKey, uid);
  }

  return uidMap.get(nameKey);
};

// Re-points every name→uid entry of a file at the routes as they now stand, so
// same-named routes keep their uids after one of them is renamed.
const syncRouteUidMap = (pathname, routes) => {
  const uidMap = getRouteUidMap(pathname);
  const occurrences = new Map();

  uidMap.clear();
  for (const route of routes) {
    const normalized = (route.name || '').trim().toLowerCase();
    const occurrence = (occurrences.get(normalized) || 0) + 1;
    occurrences.set(normalized, occurrence);
    if (route.uid) {
      uidMap.set(routeNameKey(route.name, occurrence), route.uid);
    }
  }
};

// Assigns uids to a routes array, keeping uids passed in by callers and
// disambiguating duplicate names so two routes never share a uid.
const withRouteUids = (pathname, routes) => {
  const occurrences = new Map();

  return routes.map((route) => {
    const normalized = (route.name || '').trim().toLowerCase();
    const occurrence = (occurrences.get(normalized) || 0) + 1;
    occurrences.set(normalized, occurrence);

    if (route.uid) {
      return route;
    }

    return {
      ...route,
      uid: resolveRouteUid(pathname, routeNameKey(route.name, occurrence))
    };
  });
};

const listMockServerFilePaths = (workspacePath) => {
  const mocksDir = getMocksDirPath(workspacePath);

  if (!fs.existsSync(mocksDir)) {
    return [];
  }

  return fs.readdirSync(mocksDir)
    .filter((filename) => filename.toLowerCase().endsWith('.yml'))
    .map((filename) => path.join(mocksDir, filename));
};

const readMockServerFile = (pathname) => {
  if (fileCache.has(pathname)) {
    return fileCache.get(pathname);
  }

  const content = fs.readFileSync(pathname, 'utf8');
  let parsed;
  try {
    parsed = parseMockServer(content, { format: 'yml' });
  } catch (err) {
    err.code = 'INVALID_MOCK_FILE';
    throw err;
  }
  const { legacyFormat, newerFormatVersion, ...data } = parsed;
  data.routes = withRouteUids(pathname, data.routes);

  const entry = { pathname, data };
  if (legacyFormat) {
    entry.legacyContent = content;
  }

  if (newerFormatVersion) {
    entry.newerFormatVersion = newerFormatVersion;
  }

  fileCache.set(pathname, entry);
  return entry;
};

const getLegacyBackupPathname = (pathname) => (
  path.join(path.dirname(pathname), '.backup', `${path.parse(pathname).name}.v1.yml`)
);

const invalidateMockServerFile = (pathname) => {
  fileCache.delete(pathname);
};

const removeMockServerFileFromCache = (pathname) => {
  fileCache.delete(pathname);
  routeUidsByFile.delete(pathname);
};

// Writes are synchronous: mutations are user-action-scale and each file is
// small, and a debounce would let a pending in-memory write race an external
// edit (and leave created filenames unreserved on disk).
const writeMockServerFile = (entry) => {
  if (entry.newerFormatVersion) {
    const error = new Error(
      `This mock server was saved by a newer version of Bruno (format ${entry.newerFormatVersion}). Update Bruno to edit it.`
    );
    error.code = 'MOCK_SERVER_READ_ONLY';
    fileCache.delete(entry.pathname);
    throw error;
  }

  try {
    ensureDir(path.dirname(entry.pathname));

    const backupPathname = getLegacyBackupPathname(entry.pathname);
    if (entry.legacyContent !== undefined && !fs.existsSync(backupPathname)) {
      const backupDir = path.dirname(backupPathname);
      ensureDir(backupDir);
      fs.writeFileSync(path.join(backupDir, '.gitignore'), '*\n', 'utf8');
      fs.writeFileSync(backupPathname, entry.legacyContent, 'utf8');
    }
    fs.writeFileSync(entry.pathname, stringifyMockServer(entry.data, { format: 'yml' }), 'utf8');
  } catch (err) {
    fileCache.delete(entry.pathname);
    throw err;
  }

  delete entry.legacyContent;
  fileCache.set(entry.pathname, entry);
  return entry.pathname;
};

const toInstance = (entry, workspaceUid = null) => {
  const { pathname, data } = entry;
  const source = data.source;
  const collectionPathname = source?.type === 'collection'
    ? toAbsoluteCollectionPath(getWorkspacePathFromMockFile(pathname), source.path)
    : null;

  return {
    uid: getMockServerUid(pathname),
    name: data.name || DEFAULT_MOCK_SERVER_NAME,
    port: Number(data.port) || DEFAULT_MOCK_SERVER_PORT,
    sourceType: source?.type === 'collection' || source?.type === 'spec' ? source.type : 'manual',
    collectionUid: collectionPathname ? generateUidBasedOnHash(collectionPathname) : null,
    collectionPathname,
    specPath: source?.type === 'spec' ? source.path : null,
    globalDelay: Number(data.delay) || 0,
    workspaceUid,
    pathname
  };
};

const resolveMockServerPathname = (workspacePath, mockServerUid) => {
  if (!mockServerUid) {
    throw new Error('Mock server id is required.');
  }

  const pathname = listMockServerFilePaths(workspacePath)
    .find((filePath) => getMockServerUid(filePath) === mockServerUid);

  if (!pathname) {
    // Distinguishes a genuinely missing server from parse/read failures so
    // callers don't treat a corrupt file as "server deleted" (and drop routes).
    const error = new Error('Mock server not found.');
    error.code = 'MOCK_SERVER_NOT_FOUND';
    throw error;
  }

  return pathname;
};

const getEntryByLocation = (location) => {
  if (!location?.workspacePath) {
    throw new Error('Workspace path is required.');
  }

  return readMockServerFile(resolveMockServerPathname(location.workspacePath, location.mockServerUid));
};

const listMockServers = (workspacePath, workspaceUid) => {
  const instances = [];

  for (const pathname of listMockServerFilePaths(workspacePath)) {
    try {
      instances.push(toInstance(readMockServerFile(pathname), workspaceUid));
    } catch (err) {
      console.warn(`[MockServerStore] Skipping unreadable mock server file (${pathname}): ${err.message}`);
    }
  }

  return instances;
};

const getMockServerFromFile = (pathname, workspaceUid) => {
  const entry = readMockServerFile(pathname);

  return {
    instance: toInstance(entry, workspaceUid),
    configuredPort: Number(entry.data.port) || null,
    responses: entry.data.routes
  };
};

// The source block needs a path; a renderer instance links collections by uid, so
// when the pathname is missing keep the file's existing source if it still matches.
const resolveSource = (workspacePath, instance, existingSource) => {
  if (instance.sourceType === 'spec') {
    if (!instance.specPath) {
      throw new Error('API spec path is required.');
    }

    return { type: 'spec', path: instance.specPath };
  }

  if (instance.sourceType === 'collection') {
    if (instance.collectionPathname) {
      return { type: 'collection', path: toStoredCollectionPath(workspacePath, instance.collectionPathname) };
    }

    if (
      existingSource?.type === 'collection'
      && instance.collectionUid
      && generateUidBasedOnHash(toAbsoluteCollectionPath(workspacePath, existingSource.path)) === instance.collectionUid
    ) {
      return existingSource;
    }

    throw new Error('Collection path is required.');
  }

  if (existingSource?.type === 'unsupported') {
    return existingSource;
  }

  return null;
};

// The name in the info block allows any characters (same rules as collection
// names); the filename is a sanitized, filesystem-safe derivative and may
// differ from the name. Filename collisions get a numeric suffix.
const createMockServerFilePathname = (workspacePath, name) => {
  const sanitized = sanitizeName(name);
  const base = sanitized && validateName(sanitized) ? sanitized : 'mock-server';
  const mocksDir = getMocksDirPath(workspacePath);

  let filename = `${base}.yml`;
  let counter = 1;
  while (fs.existsSync(path.join(mocksDir, filename))) {
    counter += 1;
    filename = `${base} ${counter}.yml`;
  }

  return path.join(mocksDir, filename);
};

const assertUniqueMockServerName = (workspacePath, name, excludeUid = null) => {
  const normalized = name.trim().toLowerCase();
  const isDuplicate = listMockServers(workspacePath).some((instance) => (
    instance.uid !== excludeUid && instance.name.trim().toLowerCase() === normalized
  ));

  if (isDuplicate) {
    throw new Error('A mock server with this name already exists');
  }
};

const saveMockServer = (workspacePath, instance) => {
  if (!workspacePath) {
    throw new Error('Workspace path is required.');
  }

  if (!instance?.name?.trim()) {
    throw new Error('Mock server name is required.');
  }

  assertUniqueMockServerName(workspacePath, instance.name, instance.uid || null);

  let entry;

  if (instance.uid) {
    entry = readMockServerFile(resolveMockServerPathname(workspacePath, instance.uid));
    entry.data = {
      ...entry.data,
      name: instance.name.trim(),
      port: Number(instance.port) || DEFAULT_MOCK_SERVER_PORT,
      delay: Number(instance.globalDelay) || 0,
      source: resolveSource(workspacePath, instance, entry.data.source)
    };
  } else {
    entry = {
      pathname: createMockServerFilePathname(workspacePath, instance.name),
      data: {
        name: instance.name.trim(),
        port: Number(instance.port) || DEFAULT_MOCK_SERVER_PORT,
        delay: Number(instance.globalDelay) || 0,
        source: resolveSource(workspacePath, instance, null),
        routes: []
      }
    };
  }

  writeMockServerFile(entry);
  return toInstance(entry, instance.workspaceUid);
};

const deleteMockServer = (location) => {
  const entry = getEntryByLocation(location);

  removeMockServerFileFromCache(entry.pathname);
  if (fs.existsSync(entry.pathname)) {
    fs.unlinkSync(entry.pathname);
  }
  const backupPathname = getLegacyBackupPathname(entry.pathname);
  try {
    fs.rmSync(backupPathname, { force: true, maxRetries: 3, retryDelay: 100 });
    const backupDir = path.dirname(backupPathname);
    if (fs.existsSync(backupDir) && fs.readdirSync(backupDir).every((name) => name === '.gitignore')) {
      fs.rmSync(backupDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    }
  } catch (err) {
    console.warn(`[MockServerStore] Could not remove the backup ${backupPathname}: ${err.message}`);
  }

  return { mockServerUid: location.mockServerUid };
};

const listMockResponses = (location) => getEntryByLocation(location).data.routes;

const setMockServerResponses = (location, responses) => {
  const entry = getEntryByLocation(location);
  entry.data.routes = withRouteUids(entry.pathname, responses || []);
  writeMockServerFile(entry);
  return entry.data.routes;
};

const createEmptyMockResponse = (name = 'New Mock Response') => ({
  name,
  description: '',
  request: {
    url: '/',
    method: 'GET',
    headers: [],
    params: [],
    body: {
      mode: 'none'
    }
  },
  response: {
    status: 200,
    statusText: '',
    headers: [],
    body: {
      type: 'json',
      content: ''
    }
  },
  rules: {
    operator: 'AND',
    conditions: []
  }
});

const saveMockResponse = (location, response) => {
  const entry = getEntryByLocation(location);
  const routes = [...entry.data.routes];

  const index = response?.uid ? routes.findIndex((route) => route.uid === response.uid) : -1;
  const normalizedName = response?.name?.trim().toLowerCase();
  const currentName = index >= 0 ? routes[index].name?.trim().toLowerCase() : null;

  if (normalizedName && normalizedName !== currentName) {
    const isDuplicate = routes.some((route) => (
      route.uid !== response?.uid && route.name?.trim().toLowerCase() === normalizedName
    ));
    if (isDuplicate) {
      throw new Error('A mock response with this name already exists');
    }
  }

  let nextResponse;

  if (index >= 0) {
    nextResponse = { ...response };
    routes[index] = nextResponse;
  } else {
    nextResponse = {
      ...response,
      uid: response?.uid || resolveRouteUid(entry.pathname, routeNameKey(response?.name, 1))
    };
    routes.push(nextResponse);
  }

  entry.data.routes = routes;
  writeMockServerFile(entry);

  if (index >= 0 && normalizedName && normalizedName !== currentName) {
    syncRouteUidMap(entry.pathname, routes);
  }
  return nextResponse;
};

const deleteMockResponse = (location, responseUid) => {
  const entry = getEntryByLocation(location);
  const nextRoutes = entry.data.routes.filter((route) => route.uid !== responseUid);

  if (nextRoutes.length === entry.data.routes.length) {
    throw new Error('Mock response not found.');
  }

  entry.data.routes = nextRoutes;
  writeMockServerFile(entry);
  return { responseUid };
};

const cloneMockServerResponses = (sourceLocation, targetLocation) => {
  const responses = listMockResponses(sourceLocation);
  const clonedResponses = responses.map(({ uid, ...response }) => JSON.parse(JSON.stringify(response)));
  return setMockServerResponses(targetLocation, clonedResponses);
};

const appendMockResponses = (location, responses = []) => {
  const entry = getEntryByLocation(location);
  const nextRoutes = [...entry.data.routes];
  const existingKeys = new Set(
    nextRoutes.filter((route) => route.raw === undefined).map((route) => getMockResponseRouteKey(route))
  );
  const createdIndexes = [];

  for (const response of responses) {
    const routeKey = getMockResponseRouteKey(response);
    if (existingKeys.has(routeKey)) {
      continue;
    }

    createdIndexes.push(nextRoutes.length);
    nextRoutes.push(response);
    existingKeys.add(routeKey);
  }

  // withRouteUids maps routes 1:1 in order, so indexes stay valid.
  entry.data.routes = withRouteUids(entry.pathname, nextRoutes);
  writeMockServerFile(entry);
  return createdIndexes.map((index) => entry.data.routes[index]);
};

module.exports = {
  appendMockResponses,
  cloneMockServerResponses,
  createEmptyMockResponse,
  deleteMockResponse,
  deleteMockServer,
  getMocksDirPath,
  getMockServerFromFile,
  getMockServerUid,
  invalidateMockServerFile,
  listMockResponses,
  listMockServerFilePaths,
  listMockServers,
  removeMockServerFileFromCache,
  resolveMockServerPathname,
  saveMockResponse,
  saveMockServer,
  setMockServerResponses
};
