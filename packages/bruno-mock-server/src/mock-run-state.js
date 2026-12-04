const fs = require('fs');
const os = require('os');
const net = require('net');
const path = require('path');
const { generateUidBasedOnHash } = require('@usebruno/common').utils;

const LOOPBACK_HOST = '127.0.0.1';
const ALL_INTERFACES_HOSTS = ['0.0.0.0', '::'];
const PROBE_TIMEOUT_MS = 250;

const RUN_STATE_OWNER_LABELS = {
  cli: 'bru mock run',
  app: 'the Bruno app'
};

const getRunStateDir = () => path.join(os.homedir(), '.bruno', 'mock-servers');

const getRunStatePath = (mockFile) => path.join(getRunStateDir(), `${generateUidBasedOnHash(path.resolve(mockFile))}.json`);

const describeRunStateOwner = (state) => RUN_STATE_OWNER_LABELS[state?.startedBy] || 'another process';

const isProcessAlive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
};

const isListening = (host, port) => new Promise((resolve) => {
  const socket = net.connect({ port, host: !host || ALL_INTERFACES_HOSTS.includes(host) ? LOOPBACK_HOST : host });
  const finish = (listening) => {
    socket.removeAllListeners();
    socket.destroy();
    resolve(listening);
  };

  socket.setTimeout(PROBE_TIMEOUT_MS);
  socket.once('connect', () => finish(true));
  socket.once('timeout', () => finish(false));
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
  fs.rmSync(filePath, { force: true });
};

const isRunStateLive = async (state) => (
  Boolean(state)
  && Number.isInteger(state.pid)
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
  return fs.existsSync(filePath) ? readLiveRunState(filePath) : null;
};

const listRunStates = async () => {
  const dir = getRunStateDir();
  if (!fs.existsSync(dir)) {
    return [];
  }

  const states = await Promise.all(fs.readdirSync(dir)
    .filter((filename) => filename.endsWith('.json'))
    .map((filename) => readLiveRunState(path.join(dir, filename))));

  return states
    .filter(Boolean)
    .sort((left, right) => String(left.startedAt).localeCompare(String(right.startedAt)));
};

module.exports = {
  describeRunStateOwner,
  getRunState,
  isProcessAlive,
  listRunStates,
  removeRunState,
  writeRunState
};
