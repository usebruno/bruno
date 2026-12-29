const { ipcMain } = require('electron');
const { fetchWithProxyAndCa } = require('../utils/fetch-with-proxy-and-ca');

jest.mock('electron', () => ({
  ipcMain: {
    on: jest.fn()
  }
}));

jest.mock('../utils/fetch-with-proxy-and-ca', () => ({
  fetchWithProxyAndCa: jest.fn()
}));

const getNotificationsModule = () => require('./notifications');

describe('notifications IPC', () => {
  const originalEndpoint = process.env.BRUNO_INFO_ENDPOINT;

  beforeEach(() => {
    jest.clearAllMocks();
    delete process.env.BRUNO_INFO_ENDPOINT;
  });

  afterEach(() => {
    if (originalEndpoint === undefined) {
      delete process.env.BRUNO_INFO_ENDPOINT;
    } else {
      process.env.BRUNO_INFO_ENDPOINT = originalEndpoint;
    }
    jest.restoreAllMocks();
  });

  describe('fetchNotifications', () => {
    it('fetches notifications using fetchWithProxyAndCa with default URL', async () => {
      const registerNotificationsIpc = getNotificationsModule();
      const notifications = [{ id: '1', title: 'Update available' }];
      fetchWithProxyAndCa.mockResolvedValue({
        ok: true,
        json: jest.fn().mockResolvedValue({ notifications })
      });

      const result = await registerNotificationsIpc.fetchNotifications();

      expect(fetchWithProxyAndCa).toHaveBeenCalledWith('https://appinfo.usebruno.com');
      expect(result).toEqual(notifications);
    });

    it('uses BRUNO_INFO_ENDPOINT when configured', async () => {
      const registerNotificationsIpc = getNotificationsModule();
      process.env.BRUNO_INFO_ENDPOINT = 'https://custom.example.com/info';
      fetchWithProxyAndCa.mockResolvedValue({
        ok: true,
        json: jest.fn().mockResolvedValue({})
      });

      const result = await registerNotificationsIpc.fetchNotifications();

      expect(fetchWithProxyAndCa).toHaveBeenCalledWith('https://custom.example.com/info');
      expect(result).toEqual([]);
    });

    it('throws Failed to fetch notifications error when !res.ok', async () => {
      const registerNotificationsIpc = getNotificationsModule();
      fetchWithProxyAndCa.mockResolvedValue({
        ok: false,
        status: 503,
        statusText: 'Service Unavailable',
        json: jest.fn()
      });

      await expect(registerNotificationsIpc.fetchNotifications()).rejects.toThrow(
        'Failed to fetch notifications: 503 Service Unavailable'
      );
    });
  });

  describe('registerNotificationsIpc & pushNotifications', () => {
    it('registers did-finish-load and renderer:notifications-opened handlers and sends notifications', async () => {
      const registerNotificationsIpc = getNotificationsModule();
      const notifications = [{ id: 'n1', title: 'Hello' }];
      fetchWithProxyAndCa.mockResolvedValue({
        ok: true,
        json: jest.fn().mockResolvedValue({ notifications })
      });

      const webContentsHandlers = {};
      const mainWindow = {
        isDestroyed: jest.fn(() => false),
        webContents: {
          on: jest.fn((event, handler) => {
            webContentsHandlers[event] = handler;
          }),
          send: jest.fn()
        }
      };

      const ipcHandlers = {};
      ipcMain.on.mockImplementation((channel, handler) => {
        ipcHandlers[channel] = handler;
      });

      registerNotificationsIpc(mainWindow);

      expect(mainWindow.webContents.on).toHaveBeenCalledWith('did-finish-load', expect.any(Function));
      expect(ipcMain.on).toHaveBeenCalledWith('renderer:notifications-opened', expect.any(Function));

      await webContentsHandlers['did-finish-load']();
      expect(mainWindow.webContents.send).toHaveBeenCalledWith('main:load-notifications', notifications);

      mainWindow.webContents.send.mockClear();
      await ipcHandlers['renderer:notifications-opened']();
      expect(mainWindow.webContents.send).toHaveBeenCalledWith('main:load-notifications', notifications);
    });

    it('skips webContents.send when mainWindow.isDestroyed() is true', async () => {
      const registerNotificationsIpc = getNotificationsModule();
      fetchWithProxyAndCa.mockResolvedValue({
        ok: true,
        json: jest.fn().mockResolvedValue({ notifications: [{ id: '1' }] })
      });

      const mainWindow = {
        isDestroyed: jest.fn(() => true),
        webContents: {
          send: jest.fn()
        }
      };

      await registerNotificationsIpc.pushNotifications(mainWindow);

      expect(mainWindow.webContents.send).not.toHaveBeenCalled();
    });

    it.each([null, undefined])('handles %s mainWindow gracefully without throwing', async (mainWindow) => {
      const registerNotificationsIpc = getNotificationsModule();
      fetchWithProxyAndCa.mockResolvedValue({
        ok: true,
        json: jest.fn().mockResolvedValue({ notifications: [{ id: '1' }] })
      });

      await expect(registerNotificationsIpc.pushNotifications(mainWindow)).resolves.toBeUndefined();
    });

    it('catches fetch rejection and !res.ok without throwing or calling webContents.send', async () => {
      const registerNotificationsIpc = getNotificationsModule();
      const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
      const mainWindow = {
        isDestroyed: jest.fn(() => false),
        webContents: {
          send: jest.fn()
        }
      };

      fetchWithProxyAndCa.mockRejectedValueOnce(new Error('network error'));
      await expect(registerNotificationsIpc.pushNotifications(mainWindow)).resolves.toBeUndefined();
      expect(mainWindow.webContents.send).not.toHaveBeenCalled();
      expect(errorSpy).toHaveBeenCalled();

      errorSpy.mockClear();
      fetchWithProxyAndCa.mockResolvedValueOnce({
        ok: false,
        status: 502,
        statusText: 'Bad Gateway',
        json: jest.fn()
      });
      await expect(registerNotificationsIpc.pushNotifications(mainWindow)).resolves.toBeUndefined();
      expect(mainWindow.webContents.send).not.toHaveBeenCalled();
      expect(errorSpy).toHaveBeenCalled();
    });
  });
});
