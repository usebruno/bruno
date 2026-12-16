const fs = require('fs');
const path = require('path');
const chalk = require('chalk');
const Table = require('cli-table3');
const {
  ALL_INTERFACES_HOSTS,
  buildRouteMapFromMockResponses,
  getMockServerFromFile,
  getMocksDirPath,
  listMockServerFilePaths,
  routeMapToRouteTable
} = require('@usebruno/mock-server');
const { EXIT_STATUS } = require('../constants');
const { findWorkspacePath } = require('./workspace');

const MOCK_FILE_EXTENSION = '.yml';

const createMockCommandError = (message, exitCode) => {
  const error = new Error(message);
  error.exitCode = exitCode;
  return error;
};

const exitWithError = (error, { json = false } = {}) => {
  const exitCode = error.exitCode || EXIT_STATUS.ERROR_GENERIC;

  if (json) {
    console.error(JSON.stringify({ error: error.message, code: exitCode }));
  } else {
    console.error(chalk.red(error.message));
  }

  process.exit(exitCode);
};

const isWorkspacePath = (dirPath) => fs.existsSync(path.join(dirPath, 'workspace.yml'));

const resolveWorkspacePath = (workspacePathOption) => {
  if (workspacePathOption) {
    const workspacePath = path.resolve(workspacePathOption);
    if (!isWorkspacePath(workspacePath)) {
      throw createMockCommandError(
        `Invalid workspace: workspace.yml not found in ${workspacePath}`,
        EXIT_STATUS.ERROR_WORKSPACE_NOT_FOUND
      );
    }
    return workspacePath;
  }

  const workspacePath = findWorkspacePath(process.cwd());
  if (!workspacePath) {
    throw createMockCommandError(
      'Workspace not found. Run this inside a workspace or pass --workspace-path.',
      EXIT_STATUS.ERROR_WORKSPACE_NOT_FOUND
    );
  }
  return workspacePath;
};

const readMockFile = (pathname) => {
  try {
    return { pathname, ...getMockServerFromFile(pathname) };
  } catch (error) {
    return { pathname, error };
  }
};

const loadWorkspaceMocks = (workspacePath) => listMockServerFilePaths(workspacePath).sort().map(readMockFile);

const toMockFileError = (mock) => {
  if (mock.error.code === 'INVALID_MOCK_FILE') {
    return createMockCommandError(`Invalid mock file ${mock.pathname}: ${mock.error.message}`, EXIT_STATUS.ERROR_INVALID_FILE);
  }
  return createMockCommandError(`Could not read mock file ${mock.pathname}: ${mock.error.message}`, EXIT_STATUS.ERROR_GENERIC);
};

const isMockFilePathReference = (reference) => (
  reference.toLowerCase().endsWith(MOCK_FILE_EXTENSION) || reference.includes('/') || reference.includes(path.sep)
);

const resolveMockByPath = (reference, workspacePathOption) => {
  const pathname = fs.realpathSync.native(path.resolve(reference));

  const workspacePath = path.dirname(path.dirname(pathname));
  const isInMocksDir = isWorkspacePath(workspacePath) && getMocksDirPath(workspacePath) === path.dirname(pathname);
  if (!isInMocksDir || !pathname.toLowerCase().endsWith(MOCK_FILE_EXTENSION)) {
    throw createMockCommandError(
      `A mock file must be a ${MOCK_FILE_EXTENSION} file in a workspace's mocks folder: ${pathname}`,
      EXIT_STATUS.ERROR_INVALID_FILE
    );
  }

  if (workspacePathOption && (!fs.existsSync(workspacePathOption) || fs.realpathSync.native(workspacePathOption) !== workspacePath)) {
    throw createMockCommandError(
      `Mock file ${pathname} is not in the workspace ${path.resolve(workspacePathOption)}`,
      EXIT_STATUS.ERROR_GENERIC
    );
  }

  const mock = readMockFile(pathname);
  if (mock.error) {
    throw toMockFileError(mock);
  }
  return { workspacePath, ...mock };
};

const filterByMockName = (entries, name, { getName, getPathname }) => {
  const target = name.toLowerCase();
  const byDisplayName = entries.filter((entry) => getName(entry)?.toLowerCase() === target);
  return byDisplayName.length
    ? byDisplayName
    : entries.filter((entry) => path.parse(getPathname(entry)).name.toLowerCase() === target);
};

const resolveMockByName = (name, workspacePathOption) => {
  const workspacePath = resolveWorkspacePath(workspacePathOption);
  const matches = filterByMockName(loadWorkspaceMocks(workspacePath), name, {
    getName: (entry) => entry.instance?.name,
    getPathname: (entry) => entry.pathname
  });

  if (matches.length > 1) {
    throw createMockCommandError(
      `More than one mock server is named "${name}" (${matches.map((entry) => path.relative(workspacePath, entry.pathname)).join(', ')}). Use its file path.`,
      EXIT_STATUS.ERROR_GENERIC
    );
  }

  const [mock] = matches;

  if (!mock) {
    throw createMockCommandError(
      `Mock server "${name}" not found in ${getMocksDirPath(workspacePath)}`,
      EXIT_STATUS.ERROR_MOCK_NOT_FOUND
    );
  }

  if (mock.error) {
    throw toMockFileError(mock);
  }
  return { workspacePath, ...mock };
};

const NOT_FOUND_BY_NAME_EXIT_CODES = [EXIT_STATUS.ERROR_MOCK_NOT_FOUND, EXIT_STATUS.ERROR_WORKSPACE_NOT_FOUND];

const resolveMock = (reference, workspacePathOption) => {
  if (isMockFilePathReference(reference) && fs.existsSync(path.resolve(reference))) {
    return resolveMockByPath(reference, workspacePathOption);
  }

  try {
    return resolveMockByName(reference, workspacePathOption);
  } catch (error) {
    if (isMockFilePathReference(reference) && NOT_FOUND_BY_NAME_EXIT_CODES.includes(error.exitCode)) {
      throw createMockCommandError(`Mock file not found: ${path.resolve(reference)}`, EXIT_STATUS.ERROR_FILE_NOT_FOUND);
    }
    throw error;
  }
};

const getRouteTable = (mockServerUid, workspacePath) => (
  routeMapToRouteTable(buildRouteMapFromMockResponses({ mockServerUid, workspacePath }))
);

const getPathInside = (parentPath, targetPath) => {
  const relativePath = path.relative(parentPath, targetPath);
  const isInside = relativePath && !relativePath.startsWith('..') && !path.isAbsolute(relativePath);
  return isInside ? relativePath : null;
};

const getMockSource = (instance) => ({
  type: instance.sourceType,
  path: instance.collectionPathname || instance.specPath || null
});

const formatMockSource = (instance, workspacePath) => {
  const source = getMockSource(instance);
  if (!source.path) {
    return source.type;
  }

  return `${source.type} (${getPathInside(workspacePath, source.path) || source.path})`;
};

const TABLE_CHARS_WITHOUT_ROW_LINES = { 'mid': '', 'left-mid': '', 'mid-mid': '', 'right-mid': '' };

const createTable = (head) => new Table({
  head: head.map((title) => chalk.bold(title)),
  style: { head: [], border: [] },
  chars: TABLE_CHARS_WITHOUT_ROW_LINES
});

const formatStatusCode = (statusCode) => {
  if (statusCode >= 500) return chalk.red(statusCode);
  if (statusCode >= 400) return chalk.yellow(statusCode);
  return chalk.green(statusCode);
};

const formatPort = (port) => (port ? chalk.cyan(port) : chalk.dim('not set'));

const METHOD_COLORS = {
  GET: chalk.green,
  POST: chalk.magenta,
  PUT: chalk.yellow,
  PATCH: chalk.yellow,
  DELETE: chalk.red
};

const formatMethod = (method) => (METHOD_COLORS[method] || chalk.cyan)(method);

const parsePortOption = (value) => {
  if (value === undefined || value === 'auto') {
    return value;
  }

  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw createMockCommandError(`Invalid port "${value}". Use a number from 1 to 65535, or auto.`, EXIT_STATUS.ERROR_GENERIC);
  }
  return port;
};

const parseHostOption = (value) => {
  const host = String(value ?? '').trim();
  if (!host) {
    throw createMockCommandError('Invalid host. Use an address such as 127.0.0.1, or 0.0.0.0 for all interfaces.', EXIT_STATUS.ERROR_GENERIC);
  }
  return host;
};

const parseDelayOption = (value) => {
  if (value === undefined) {
    return undefined;
  }

  if (!Number.isInteger(value) || value < 0) {
    throw createMockCommandError(`Invalid delay "${value}". Use a whole number of milliseconds, 0 or more.`, EXIT_STATUS.ERROR_GENERIC);
  }
  return value;
};

const formatMockUrl = (host, port) => {
  if (!host || ALL_INTERFACES_HOSTS.includes(host)) {
    return `http://localhost:${port}`;
  }
  return host.includes(':') ? `http://[${host}]:${port}` : `http://${host}:${port}`;
};

const formatRouteTable = (routes) => {
  const table = createTable(['Method', 'Path', 'Response', 'Status']);
  routes.forEach((route) => route.responses.forEach((response, index) => table.push([
    index === 0 ? formatMethod(route.method) : '',
    index === 0 ? route.path : '',
    response.name,
    formatStatusCode(response.status)
  ])));
  return table.toString();
};

module.exports = {
  createMockCommandError,
  createTable,
  exitWithError,
  filterByMockName,
  formatMockSource,
  formatMockUrl,
  formatMethod,
  formatPort,
  formatRouteTable,
  formatStatusCode,
  getMockSource,
  getPathInside,
  getRouteTable,
  isMockFilePathReference,
  loadWorkspaceMocks,
  parseDelayOption,
  parseHostOption,
  parsePortOption,
  resolveMock,
  resolveWorkspacePath
};
