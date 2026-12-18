const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { PROBE_TIMEOUT_MS, getProbeHost, isValidPort } = require('./port-probe');

const MAX_CLAIM_ATTEMPTS = 3;
const CONFIRM_TIMEOUT_MS = 2000;
const RUN_PROBE_HEADER = 'x-bruno-mock-run-probe';
const RUN_ID_HEADER = 'x-bruno-mock-run-id';

const RUN_IDENTITY = {
  CONFIRMED: 'confirmed',
  REFUTED: 'refuted',
  UNKNOWN: 'unknown'
};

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
  && typeof state.startedBy === 'string'
  && typeof state.startedAt === 'string'
  && typeof state.runId === 'string'
  && state.runId.length > 0
  && (state.workspaceKey === null || typeof state.workspaceKey === 'string')
);

const isRefutingProbeError = (error) => error.code === 'ECONNREFUSED' || String(error.code).startsWith('HPE_');

const probeRunIdentity = (state, timeoutMs = PROBE_TIMEOUT_MS) => new Promise((resolve) => {
  const request = http.request({
    host: getProbeHost(state.host),
    port: state.port,
    method: 'GET',
    path: '/',
    agent: false,
    headers: { [RUN_PROBE_HEADER]: '1' }
  });
  let settled = false;
  let timer = null;
  const finish = (result) => {
    if (settled) {
      return;
    }
    settled = true;
    clearTimeout(timer);
    request.destroy();
    resolve(result);
  };
  timer = setTimeout(() => finish(RUN_IDENTITY.UNKNOWN), timeoutMs);

  request.on('response', (response) => {
    finish(response.headers[RUN_ID_HEADER] === state.runId ? RUN_IDENTITY.CONFIRMED : RUN_IDENTITY.REFUTED);
  });
  request.on('error', (error) => finish(isRefutingProbeError(error) ? RUN_IDENTITY.REFUTED : RUN_IDENTITY.UNKNOWN));
  request.end();
});

const isRunStateLive = async (state) => (
  isValidRunState(state)
  && isProcessAlive(state.pid)
  && (await probeRunIdentity(state)) !== RUN_IDENTITY.REFUTED
);

const confirmRunIdentity = async (state) => (
  isProcessAlive(state.pid) ? probeRunIdentity(state, CONFIRM_TIMEOUT_MS) : RUN_IDENTITY.REFUTED
);

const removeRunState = (mockFile, pid = process.pid) => {
  const filePath = getRunStatePath(mockFile);
  if (readRunStateFile(filePath)?.pid === pid) {
    removeRunStateFile(filePath);
  }
};

const restoreRunStateFile = (takenPath, filePath) => {
  try {
    fs.linkSync(takenPath, filePath);
  } catch (error) {
    if (error.code !== 'EEXIST') {
      console.warn(`[MockServer] Could not put back the mock server record ${filePath}: ${error.message}`);
    }
  }
};

const removeStaleRunStateFile = (filePath, staleState) => {
  const takenPath = `${filePath}.${process.pid}.${crypto.randomUUID()}.stale`;
  try {
    fs.renameSync(filePath, takenPath);
  } catch (error) {
    if (error.code !== 'ENOENT') {
      console.warn(`[MockServer] Could not remove the mock server record ${filePath}: ${error.message}`);
    }
    return;
  }

  const taken = readRunStateFile(takenPath);
  const isStale = !taken || (taken.pid === staleState?.pid && taken.startedAt === staleState?.startedAt);
  if (!isStale) {
    restoreRunStateFile(takenPath, filePath);
  }
  removeRunStateFile(takenPath);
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

  fs.mkdirSync(path.dirname(filePath), { recursive: true, mode: 0o700 });
  fs.writeFileSync(tempPath, JSON.stringify({
    mockFile: path.resolve(mockFile),
    workspaceKey: workspacePath ? toCanonicalPath(workspacePath) : null,
    ...fields,
    startedAt: new Date().toISOString()
  }, null, 2), { mode: 0o600 });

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
  return fs.existsSync(filePath) ? readLiveRunState(filePath) : null;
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
  RUN_ID_HEADER,
  RUN_IDENTITY,
  RUN_PROBE_HEADER,
  claimRunState,
  confirmRunIdentity,
  describeRunLocation,
  getRunState,
  isProcessAlive,
  listRunStates,
  removeRunState,
  toCanonicalPath
};
