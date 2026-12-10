const fs = require('fs');
const os = require('os');
const net = require('net');
const path = require('path');
const crypto = require('crypto');
const { ALL_INTERFACES_HOSTS, LOCALHOST_IPV4 } = require('./constants');

const PROBE_TIMEOUT_MS = 250;

const getHomeDir = () => (process.platform === 'linux' && process.env.SNAP_REAL_HOME) || os.homedir();

const getRunStateDir = () => path.join(getHomeDir(), '.bruno', 'mock-servers');

const realpathOrNull = (target) => {
  try {
    return fs.realpathSync.native(target);
  } catch {
    return null;
  }
};

const toCanonicalPath = (target) => {
  const resolved = path.resolve(target);
  const realDir = realpathOrNull(path.dirname(resolved));
  return realpathOrNull(resolved) || (realDir ? path.join(realDir, path.basename(resolved)) : resolved);
};

const getRunStatePath = (mockFile) => {
  const digest = crypto.createHash('sha256').update(toCanonicalPath(mockFile)).digest('hex');
  return path.join(getRunStateDir(), `${digest}.json`);
};

const describeRunLocation = (state) => {
  if (state?.startedBy === 'app') {
    return 'Bruno app';
  }
  if (state?.startedBy === 'cli') {
    return `bru mock run, pid ${state.pid}`;
  }
  return `pid ${state?.pid}`;
};

const isProcessAlive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code !== 'ESRCH';
  }
};

const PORT_PROBE = {
  LISTENING: 'listening',
  CLOSED: 'closed',
  UNKNOWN: 'unknown'
};

const probePort = (host, port) => new Promise((resolve) => {
  const probeHost = !host || ALL_INTERFACES_HOSTS.includes(host) ? LOCALHOST_IPV4 : host;
  const socket = net.connect({ port, host: probeHost });
  const finish = (result) => {
    socket.removeAllListeners();
    socket.destroy();
    resolve(result);
  };

  socket.setTimeout(PROBE_TIMEOUT_MS);
  socket.once('connect', () => finish(PORT_PROBE.LISTENING));
  socket.once('timeout', () => finish(PORT_PROBE.UNKNOWN));
  socket.once('error', (error) => finish(error.code === 'ECONNREFUSED' ? PORT_PROBE.CLOSED : PORT_PROBE.UNKNOWN));
});

const readRunStateFile = (filePath) => {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
};

const removeRunStateFile = (filePath) => {
  try {
    fs.rmSync(filePath, { force: true });
  } catch (error) {
    console.warn(`[MockServer] Could not remove the mock server record ${filePath}: ${error.message}`);
  }
};

const isRunStateLive = async (state) => (
  Boolean(state)
  && Number.isInteger(state.pid)
  && state.pid > 0
  && isProcessAlive(state.pid)
  && (await probePort(state.host, state.port)) !== PORT_PROBE.CLOSED
);

const writeRunState = ({ mockFile, workspacePath, ...fields }) => {
  const filePath = getRunStatePath(mockFile);
  const tempPath = `${filePath}.${process.pid}.tmp`;

  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(tempPath, JSON.stringify({
    mockFile: path.resolve(mockFile),
    mockFileKey: toCanonicalPath(mockFile),
    workspacePath,
    workspaceKey: workspacePath ? toCanonicalPath(workspacePath) : null,
    ...fields,
    startedAt: new Date().toISOString()
  }, null, 2));
  fs.renameSync(tempPath, filePath);
};

const removeRunState = (mockFile, pid = process.pid) => {
  const filePath = getRunStatePath(mockFile);
  if (readRunStateFile(filePath)?.pid === pid) {
    removeRunStateFile(filePath);
  }
};

const removeStaleRunStateFile = (filePath, staleState) => {
  const current = readRunStateFile(filePath);
  if (!current || (current.pid === staleState?.pid && current.startedAt === staleState?.startedAt)) {
    removeRunStateFile(filePath);
  }
};

const readLiveRunState = async (filePath) => {
  const state = readRunStateFile(filePath);
  if (state && await isRunStateLive(state)) {
    return state;
  }

  removeStaleRunStateFile(filePath, state);
  return null;
};

const getRunState = async (mockFile) => {
  const filePath = getRunStatePath(mockFile);
  const state = fs.existsSync(filePath) ? await readLiveRunState(filePath) : null;
  return state && state.mockFileKey === toCanonicalPath(mockFile) ? state : null;
};

const listRunStates = async () => {
  const dir = getRunStateDir();
  let filenames;
  try {
    filenames = fs.existsSync(dir) ? fs.readdirSync(dir) : [];
  } catch (error) {
    console.warn(`[MockServer] Could not read mock server records in ${dir}: ${error.message}`);
    return [];
  }

  const states = await Promise.all(filenames
    .filter((filename) => filename.endsWith('.json'))
    .map((filename) => readLiveRunState(path.join(dir, filename))));

  return states
    .filter(Boolean)
    .sort((left, right) => String(left.startedAt).localeCompare(String(right.startedAt)));
};

module.exports = {
  describeRunLocation,
  getRunState,
  isProcessAlive,
  listRunStates,
  removeRunState,
  toCanonicalPath,
  writeRunState
};
