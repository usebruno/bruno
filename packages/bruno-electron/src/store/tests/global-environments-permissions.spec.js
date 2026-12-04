const fs = require('fs');
const os = require('os');
const path = require('path');

let mockUserDataPath;

jest.mock('electron', () => ({
  app: { getPath: () => mockUserDataPath, getVersion: () => '2.0.0' },
  ipcMain: { on: jest.fn() }
}));

// chmod/file-mode bits are a POSIX concept; skip permission assertions on Windows
// instead of asserting behavior that platform doesn't have.
const testOnPosix = process.platform === 'win32' ? test.skip : test;
const modeOf = (filePath) => fs.statSync(filePath).mode & 0o777;
const VALID_UID = 'yDlwWe3qgimPG20G7AbF7'; // 21 chars, matching the schema's nanoid length check

describe('GlobalEnvironmentsStore file permissions', () => {
  let storePath;

  beforeEach(() => {
    mockUserDataPath = fs.mkdtempSync(path.join(os.tmpdir(), 'bruno-userdata-'));
    storePath = path.join(mockUserDataPath, 'global-environments.json');
    jest.resetModules();
  });

  afterEach(() => {
    fs.rmSync(mockUserDataPath, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  });

  testOnPosix('creates the store file at owner-only permissions', () => {
    const { globalEnvironmentsStore } = require('../global-environments');

    globalEnvironmentsStore.addGlobalEnvironment({ uid: VALID_UID, name: 'Test', variables: [], color: null });

    expect(fs.existsSync(storePath)).toBe(true);
    expect(modeOf(storePath)).toBe(0o600);
  });

  testOnPosix('restricts a pre-existing, overly permissive store file on its next write', () => {
    fs.writeFileSync(storePath, JSON.stringify({ environments: [] }));
    fs.chmodSync(storePath, 0o644); // pin the exact mode regardless of the process umask
    expect(modeOf(storePath)).toBe(0o644);

    const { globalEnvironmentsStore } = require('../global-environments');
    globalEnvironmentsStore.addGlobalEnvironment({ uid: VALID_UID, name: 'Test', variables: [], color: null });

    expect(modeOf(storePath)).toBe(0o600);
  });

  testOnPosix('restricts a pre-existing store file on its next write even under Snap packaging', () => {
    // Under process.env.SNAP, conf (the library electron-store wraps) writes the
    // store in place with a plain fs.writeFileSync instead of its usual
    // temp-file-then-rename approach, so configFileMode alone never gets a newly
    // created file to apply to for an already-existing store.
    const previousSnap = process.env.SNAP;
    process.env.SNAP = 'true';
    try {
      fs.writeFileSync(storePath, JSON.stringify({ environments: [] }));
      fs.chmodSync(storePath, 0o644);
      expect(modeOf(storePath)).toBe(0o644);

      const { globalEnvironmentsStore } = require('../global-environments');
      globalEnvironmentsStore.addGlobalEnvironment({ uid: VALID_UID, name: 'Test', variables: [], color: null });

      expect(modeOf(storePath)).toBe(0o600);
    } finally {
      if (previousSnap === undefined) {
        delete process.env.SNAP;
      } else {
        process.env.SNAP = previousSnap;
      }
    }
  });
});
