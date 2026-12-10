const fs = require('fs');
const os = require('os');
const net = require('net');
const path = require('path');
const crypto = require('crypto');
const { ALL_INTERFACES_HOSTS, LOCALHOST_IPV4 } = require('./constants');

const PROBE_TIMEOUT_MS = 250;
const LOOPBACK_HOSTS = [LOCALHOST_IPV4, 'localhost', '::1'];

const getRunStateDir = () => path.join(os.homedir(), '.bruno', 'mock-servers');

const realpathOrNull = (target) => {
  try {
    return fs.realpathSync.native(target);
  } catch {
    return null;
  }
};

const getRunStateKey = (mockFile) => {
  const resolved = path.resolve(mockFile);
  const realDir = realpathOrNull(path.dirname(resolved));
  return realpathOrNull(resolved) || (realDir ? path.join(realDir, path.basename(resolved)) : resolved);
};

const getRunStatePath = (mockFile) => {
  const digest = crypto.createHash('sha256').update(getRunStateKey(mockFile)).digest('hex');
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

const isListening = (host, port) => new Promise((resolve) => {
  const probeHost = !host || ALL_INTERFACES_HOSTS.includes(host) ? LOCALHOST_IPV4 : host;
  const socket = net.connect({ port, host: probeHost });
  const finish = (listening) => {
    socket.removeAllListeners();
    socket.destroy();
    resolve(listening);
  };

  socket.setTimeout(PROBE_TIMEOUT_MS);
  socket.once('connect', () => finish(true));
  socket.once('timeout', () => finish(LOOPBACK_HOSTS.includes(probeHost)));
  socket.once('error', () => finish(false));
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
  && isListening(state.host, state.port)
);

const writeRunState = ({ mockFile, ...fields }) => {
  const filePath = getRunStatePath(mockFile);
  const tempPath = `${filePath}.${process.pid}.tmp`;

  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(tempPath, JSON.stringify({
    mockFile: path.resolve(mockFile),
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

const readLiveRunState = async (filePath) => {
  const state = readRunStateFile(filePath);
  if (state && await isRunStateLive(state)) {
    return state;
  }

  removeRunStateFile(filePath);
  return null;
};

const getRunState = async (mockFile) => {
  const filePath = getRunStatePath(mockFile);
  const state = fs.existsSync(filePath) ? await readLiveRunState(filePath) : null;
  return state && getRunStateKey(state.mockFile) === getRunStateKey(mockFile) ? state : null;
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
  writeRunState
};
