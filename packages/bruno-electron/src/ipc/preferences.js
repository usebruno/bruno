const fs = require('fs');
const { ipcMain, nativeTheme } = require('electron');
const { getPreferences, savePreferences } = require('../store/preferences');
const { getGitVersion } = require('../utils/git');
const { globalEnvironmentsStore } = require('../store/global-environments');
const { getCachedSystemProxy, fetchSystemProxy } = require('../store/system-proxy');
const { resolveDefaultLocation } = require('../utils/default-location');
const onboardUser = require('../app/onboarding');
const LastOpenedCollections = require('../store/last-opened-collections');
const WindowStateStore = require('../store/window-state');
const { clearAgentCache, clearPacCache, clearAlpnCache, closeAllSessions: closeAllHttp2Sessions } = require('@usebruno/requests');
const { mockServer } = require('@usebruno/mock-server');
const { saveSearchFolders, saveSearchWholeComputer } = require('../store/preferences');

const registerPreferencesIpc = (mainWindow) => {
  const lastOpenedCollections = new LastOpenedCollections();

  const onboardingPromise = onboardUser(mainWindow, lastOpenedCollections);

  ipcMain.handle('renderer:ready', async (event) => {
    await onboardingPromise;

    // load preferences
    const preferences = getPreferences();

    // Set the default location if it hasn't been set by the user
    if (!preferences.general?.defaultLocation || !fs.existsSync(preferences.general.defaultLocation)) {
      preferences.general ??= {};
      preferences.general.defaultLocation = resolveDefaultLocation();
      await savePreferences(preferences);
    }

    mainWindow.webContents.send('main:load-preferences', preferences);

    try {
      // load global environments
      const globalEnvironments = globalEnvironmentsStore.getGlobalEnvironments();
      let activeGlobalEnvironmentUid = globalEnvironmentsStore.getActiveGlobalEnvironmentUid();
      activeGlobalEnvironmentUid = globalEnvironments?.find((env) => env?.uid == activeGlobalEnvironmentUid) ? activeGlobalEnvironmentUid : null;
      mainWindow.webContents.send('main:load-global-environments', { globalEnvironments, activeGlobalEnvironmentUid });
    } catch (error) {
      console.error('Error occured while fetching global environements!');
      console.error(error);
    }

    // Spawns `git --version`; nothing below depends on it, so don't hold up workspace loading.
    getGitVersion()
      .then((gitVersion) => {
        if (!mainWindow.isDestroyed()) {
          mainWindow.webContents.send('main:git-version', gitVersion);
        }
      })
      .catch((error) => console.error('Failed to send git version:', error));

    ipcMain.emit('main:renderer-ready', mainWindow);
  });

  ipcMain.on('main:open-preferences', () => {
    mainWindow.webContents.send('main:open-preferences');
  });

  ipcMain.handle('renderer:save-preferences', async (event, preferences) => {
    try {
      const wasMockServerEnabled = mockServer.isMockServerEnabled();
      await savePreferences(preferences);
      if (wasMockServerEnabled && !mockServer.isMockServerEnabled()) {
        await mockServer.stopAll().catch((error) => console.error('Failed to stop mock servers', error));
      }
    } catch (error) {
      return Promise.reject(error);
    }
  });

  ipcMain.handle('renderer:clear-http-https-agent-cache', async () => {
    try {
      clearAgentCache();
      closeAllHttp2Sessions();
      clearAlpnCache();
    } catch (error) {
      return Promise.reject(error);
    }
  });

  ipcMain.handle('renderer:save-search-folders', (event, folders) => saveSearchFolders(folders));
  ipcMain.handle('renderer:save-search-whole-computer', (event, enabled) => saveSearchWholeComputer(enabled));

  ipcMain.handle('renderer:refresh-pac-cache', async () => {
    try {
      clearPacCache();
      clearAgentCache();
      closeAllHttp2Sessions();
      clearAlpnCache();
    } catch (error) {
      return Promise.reject(error);
    }
  });

  ipcMain.on('renderer:theme-change', (event, theme, themeBg) => {
    nativeTheme.themeSource = theme;
    const windowStateStore = new WindowStateStore();
    windowStateStore.setThemeMode(theme);
    if (themeBg) {
      windowStateStore.setThemeBg(themeBg);
    }
  });

  ipcMain.handle('renderer:get-system-proxy-variables', async () => {
    return await getCachedSystemProxy();
  });

  ipcMain.handle('renderer:refresh-system-proxy', async () => {
    const variables = await fetchSystemProxy({ refresh: true });
    clearPacCache();
    clearAgentCache();
    closeAllHttp2Sessions();
    clearAlpnCache();
    return variables;
  });
};

module.exports = registerPreferencesIpc;
