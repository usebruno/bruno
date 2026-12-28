const os = require('node:os');

jest.mock('electron', () => ({
  ipcMain: { handle: jest.fn() },
  dialog: { showOpenDialog: jest.fn() }
}));

const { ipcMain } = require('electron');
const registerFilesystemIpc = require('./filesystem');

const originalPlatform = Object.getOwnPropertyDescriptor(process, 'platform');

describe('filesystem IPC', () => {
  beforeEach(() => {
    ipcMain.handle.mockClear();
    registerFilesystemIpc({});
  });

  afterEach(() => {
    Object.defineProperty(process, 'platform', originalPlatform);
    jest.restoreAllMocks();
  });

  it('tells the window the home folder, the real one of a snap on Linux', () => {
    const [, getHomePath] = ipcMain.handle.mock.calls.find(([channel]) => channel === 'renderer:get-home-path');

    expect(getHomePath()).toBe(os.homedir());

    Object.defineProperty(process, 'platform', { value: 'linux' });
    jest.replaceProperty(process, 'env', { ...process.env, SNAP_REAL_HOME: '/snap/real-home' });

    expect(getHomePath()).toBe('/snap/real-home');
  });
});
