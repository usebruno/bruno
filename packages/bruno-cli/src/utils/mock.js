const fs = require('fs');
const path = require('path');
const { getMockServerDelayError } = require('@usebruno/common').utils;
const chalk = require('chalk');
const Table = require('cli-table3');
const { ALL_INTERFACES_HOSTS, getMockServerFromFile, getMocksDirPath } = require('@usebruno/mock-server');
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

const loadWorkspaceMocks = (workspacePath) => {
  const mocksDir = getMocksDirPath(workspacePath);
  if (!fs.existsSync(mocksDir)) {
    return [];
  }

  return fs.readdirSync(mocksDir)
    .filter((filename) => filename.toLowerCase().endsWith(MOCK_FILE_EXTENSION))
    .sort()
    .map((filename) => readMockFile(path.join(mocksDir, filename)));
};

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
  const resolvedPath = path.resolve(reference);
  if (!fs.existsSync(resolvedPath)) {
    throw createMockCommandError(`Mock file not found: ${resolvedPath}`, EXIT_STATUS.ERROR_FILE_NOT_FOUND);
  }

  const pathname = fs.realpathSync.native(resolvedPath);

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

const resolveMock = (reference, workspacePathOption) => (
  isMockFilePathReference(reference)
    ? resolveMockByPath(reference, workspacePathOption)
    : resolveMockByName(reference, workspacePathOption)
);

const getMockSource = (instance) => ({
  type: instance.sourceType,
  path: instance.collectionPathname || instance.specPath || null
});

const formatMockSource = (instance, workspacePath) => {
  const source = getMockSource(instance);
  if (!source.path) {
    return source.type;
  }

  const relativePath = path.relative(workspacePath, source.path);
  const displayPath = relativePath && !relativePath.startsWith('..') && !path.isAbsolute(relativePath) ? relativePath : source.path;
  return `${source.type} (${displayPath})`;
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

const parseDelayOption = (value) => {
  if (value === undefined) {
    return undefined;
  }

  const error = getMockServerDelayError(value);
  if (error) {
    throw createMockCommandError(error, EXIT_STATUS.ERROR_GENERIC);
  }
  return value;
};

const getMockFileDelay = (mock) => {
  const delay = mock.instance.globalDelay;
  const error = getMockServerDelayError(delay);
  if (error) {
    const file = path.relative(mock.workspacePath, mock.pathname);
    throw createMockCommandError(
      `${error}. ${file} sets ${delay} ms; change it in the Bruno app or pass --delay.`,
      EXIT_STATUS.ERROR_GENERIC
    );
  }
  return delay;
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
  getMockFileDelay,
  getMockSource,
  isMockFilePathReference,
  loadWorkspaceMocks,
  parseDelayOption,
  parsePortOption,
  resolveMock,
  resolveWorkspacePath
};
