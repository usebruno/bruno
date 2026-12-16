const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { PORT_PROBE, isValidPort, probePort } = require('./port-probe');

const MAX_CLAIM_ATTEMPTS = 3;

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
  if (state.startedBy === 'app') {
    return 'Bruno app';
  }
  if (state.startedBy === 'cli') {
    return `bru mock run, pid ${state.pid}`;
  }
  return `pid ${state.pid}`;
};

const isProcessAlive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code !== 'ESRCH';
  }
};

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

const isValidRunState = (state) => (
  Boolean(state)
  && typeof state === 'object'
  && Number.isInteger(state.pid)
  && state.pid > 0
  && isValidPort(state.port)
  && typeof state.host === 'string'
  && typeof state.name === 'string'
  && typeof state.mockFile === 'string'
  && typeof state.mockFileKey === 'string'
  && typeof state.startedBy === 'string'
  && typeof state.startedAt === 'string'
  && (state.workspaceKey === null || typeof state.workspaceKey === 'string')
);

const isRunStateLive = async (state) => (
  isValidRunState(state)
  && isProcessAlive(state.pid)
  && (await probePort(state.host, state.port)) !== PORT_PROBE.CLOSED
);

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

const claimRunState = async ({ mockFile, workspacePath, ...fields }) => {
  const filePath = getRunStatePath(mockFile);
  const tempPath = `${filePath}.${process.pid}.tmp`;

  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(tempPath, JSON.stringify({
    mockFile: path.resolve(mockFile),
    mockFileKey: toCanonicalPath(mockFile),
    workspaceKey: workspacePath ? toCanonicalPath(workspacePath) : null,
    ...fields,
    startedAt: new Date().toISOString()
  }, null, 2));

  try {
    for (let attempt = 0; attempt < MAX_CLAIM_ATTEMPTS; attempt += 1) {
      try {
        fs.linkSync(tempPath, filePath);
        return null;
      } catch (error) {
        if (error.code !== 'EEXIST') {
          throw error;
        }
      }

      const holder = await readLiveRunState(filePath);
      if (holder && holder.pid !== process.pid) {
        return holder;
      }
      if (holder) {
        removeRunStateFile(filePath);
      }
    }
    throw new Error(`another process kept replacing ${filePath}`);
  } finally {
    fs.rmSync(tempPath, { force: true });
  }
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
  claimRunState,
  describeRunLocation,
  getRunState,
  isProcessAlive,
  listRunStates,
  removeRunState,
  toCanonicalPath
};
