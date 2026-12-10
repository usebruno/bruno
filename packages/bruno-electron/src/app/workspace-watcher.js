const _ = require('lodash');
const fs = require('fs');
const path = require('path');
const chokidar = require('chokidar');
const yaml = require('js-yaml');
const { generateUidBasedOnHash, uuid } = require('../utils/common');
const { getWorkspaceUid, normalizeWorkspaceConfig } = require('../utils/workspace-config');
const { parseEnvironment } = require('@usebruno/filestore');
const { parseValueByDataType } = require('@usebruno/common/utils');
const EnvironmentSecretsStore = require('../store/env-secrets');
const { decryptStringSafe } = require('../utils/encryption');
const dotEnvWatcher = require('./dotenv-watcher');
const { getPollingOptions, addPollingFallback } = require('../utils/watcher');
const {
  getMocksDirPath,
  getMockServerFromFile,
  getMockServerUid,
  invalidateMockServerFile,
  removeMockServerFileFromCache
} = require('@usebruno/mock-server');

const environmentSecretsStore = new EnvironmentSecretsStore();

const DEFAULT_WORKSPACE_NAME = 'My Workspace';

const envHasSecrets = (environment) => {
  const secrets = _.filter(environment.variables, (v) => v.secret === true);
  return secrets && secrets.length > 0;
};

const handleWorkspaceFileChange = (win, workspacePath) => {
  try {
    const workspaceFilePath = path.join(workspacePath, 'workspace.yml');

    if (!fs.existsSync(workspaceFilePath)) {
      return;
    }

    const yamlContent = fs.readFileSync(workspaceFilePath, 'utf8');
    const rawConfig = yaml.load(yamlContent);
    const workspaceConfig = normalizeWorkspaceConfig(rawConfig);

    const type = workspaceConfig.info?.type || workspaceConfig.type;
    if (type !== 'workspace') {
      return;
    }

    const workspaceUid = getWorkspaceUid(workspacePath);
    const isDefault = workspaceUid === 'default';

    win.webContents.send('main:workspace-config-updated', workspacePath, workspaceUid, {
      ...workspaceConfig,
      name: isDefault ? DEFAULT_WORKSPACE_NAME : workspaceConfig.name,
      type: isDefault ? 'default' : workspaceConfig.type
    });
  } catch (error) {
    console.error('Error handling workspace file change:', error);
  }
};

const parseGlobalEnvironmentFile = async (pathname, workspacePath, workspaceUid) => {
  const basename = path.basename(pathname);
  const environmentName = basename.slice(0, -'.yml'.length);

  const file = {
    meta: {
      workspaceUid,
      pathname,
      name: basename
    }
  };

  const content = fs.readFileSync(pathname, 'utf8');
  file.data = await parseEnvironment(content, { format: 'yml' });
  file.data.name = environmentName;
  file.data.uid = generateUidBasedOnHash(pathname);

  _.each(_.get(file, 'data.variables', []), (variable) => {
    if (!variable.uid) {
      variable.uid = uuid();
    }
  });

  if (envHasSecrets(file.data)) {
    const envSecrets = environmentSecretsStore.getEnvSecrets(workspacePath, file.data);
    _.each(envSecrets, (secret) => {
      const variable = _.find(file.data.variables, (v) => v.name === secret.name && v.secret);
      if (variable && secret.value) {
        const decryptionResult = decryptStringSafe(secret.value);
        variable.value = parseValueByDataType(decryptionResult.value, variable.dataType);
      }
    });
  }

  return file;
};

const handleGlobalEnvironmentFileAdd = async (win, pathname, workspacePath, workspaceUid) => {
  try {
    const file = await parseGlobalEnvironmentFile(pathname, workspacePath, workspaceUid);
    win.webContents.send('main:workspace-environment-added', workspaceUid, file);
  } catch (error) {
    console.error('Error handling global environment file add:', error);
  }
};

const handleGlobalEnvironmentFileChange = async (win, pathname, workspacePath, workspaceUid) => {
  try {
    const file = await parseGlobalEnvironmentFile(pathname, workspacePath, workspaceUid);
    win.webContents.send('main:workspace-environment-changed', workspaceUid, file);
  } catch (error) {
    console.error('Error handling global environment file change:', error);
  }
};

const handleGlobalEnvironmentFileUnlink = async (win, pathname, workspaceUid) => {
  try {
    const environmentUid = generateUidBasedOnHash(pathname);
    win.webContents.send('main:workspace-environment-deleted', workspaceUid, environmentUid);
  } catch (error) {
    console.error('Error handling global environment file unlink:', error);
  }
};

const handleMockServerFileAddOrChange = (win, pathname, workspaceUid, channel) => {
  if (win.isDestroyed()) {
    return;
  }

  try {
    invalidateMockServerFile(pathname);
    const mockServerFile = getMockServerFromFile(pathname, workspaceUid);
    win.webContents.send(channel, workspaceUid, mockServerFile);
  } catch (error) {
    console.error('Error handling mock server file change:', error);
  }
};

const handleMockServerFileUnlink = (win, pathname, workspaceUid) => {
  if (win.isDestroyed()) {
    return;
  }

  try {
    removeMockServerFileFromCache(pathname);
    win.webContents.send('main:workspace-mock-server-deleted', workspaceUid, getMockServerUid(pathname));
  } catch (error) {
    console.error('Error handling mock server file unlink:', error);
  }
};

class WorkspaceWatcher {
  constructor() {
    this.watchers = {};
    this.environmentWatchers = {};
    this.mockServerWatchers = {};
    // watchers are created on a short delay; track it so a newer addWatcher (or a removal) cancels it
    this.pendingSetups = {};
  }

  _cancelPendingSetup(workspacePath) {
    if (this.pendingSetups[workspacePath]) {
      clearTimeout(this.pendingSetups[workspacePath]);
      delete this.pendingSetups[workspacePath];
    }
  }

  _closeMockServerWatcher(workspacePath) {
    if (this.mockServerWatchers[workspacePath]) {
      this.mockServerWatchers[workspacePath].close();
      delete this.mockServerWatchers[workspacePath];
    }
  }

  _addMockServerWatcher(win, workspacePath, workspaceUid, pollingMode = null) {
    const mocksDir = getMocksDirPath(workspacePath);
    const self = this;
    const { usePolling, interval, binaryInterval } = getPollingOptions(mocksDir, pollingMode);

    this._closeMockServerWatcher(workspacePath);

    if (!fs.existsSync(mocksDir)) {
      const dirWatcher = chokidar.watch(mocksDir, {
        ignoreInitial: false,
        persistent: true,
        ignorePermissionErrors: true,
        usePolling,
        interval,
        binaryInterval,
        depth: 0
      });

      dirWatcher.on('addDir', () => {
        dirWatcher.close();
        self._addMockServerWatcher(win, workspacePath, workspaceUid, pollingMode);
      });

      addPollingFallback(dirWatcher, {
        watchPath: mocksDir,
        isPolling: usePolling,
        restart: (fallbackMode) => self._addMockServerWatcher(win, workspacePath, workspaceUid, fallbackMode)
      });

      this.mockServerWatchers[workspacePath] = dirWatcher;
      return;
    }

    const mockServerWatcher = chokidar.watch(path.join(mocksDir, '*.yml'), {
      // On a recovery rebuild, replay existing files: an edit made while no watcher was running would
      // otherwise leave a stale mock cache that a later save could write back over the edit.
      ignoreInitial: !pollingMode,
      persistent: true,
      ignorePermissionErrors: true,
      usePolling,
      interval,
      binaryInterval,
      awaitWriteFinish: {
        stabilityThreshold: 100,
        pollInterval: 10
      }
    });

    mockServerWatcher.on('add', (pathname) => {
      handleMockServerFileAddOrChange(win, pathname, workspaceUid, 'main:workspace-mock-server-added');
    });

    mockServerWatcher.on('change', (pathname) => {
      handleMockServerFileAddOrChange(win, pathname, workspaceUid, 'main:workspace-mock-server-changed');
    });

    mockServerWatcher.on('unlink', (pathname) => {
      handleMockServerFileUnlink(win, pathname, workspaceUid);
    });

    addPollingFallback(mockServerWatcher, {
      watchPath: mocksDir,
      isPolling: usePolling,
      restart: (fallbackMode) => self._addMockServerWatcher(win, workspacePath, workspaceUid, fallbackMode)
    });

    this.mockServerWatchers[workspacePath] = mockServerWatcher;
  }

  addWatcher(win, workspacePath, pollingMode = null) {
    const workspaceFilePath = path.join(workspacePath, 'workspace.yml');
    const environmentsDir = path.join(workspacePath, 'environments');
    const workspaceUid = getWorkspaceUid(workspacePath);

    // Without this, two calls inside the delay below would both create watchers and the first set
    // would leak, never closed. That is the normal case on a network share: every sub-watcher fails
    // at once and each one asks for a restart with polling.
    this._cancelPendingSetup(workspacePath);

    if (this.watchers[workspacePath]) {
      this.watchers[workspacePath].close();
    }
    if (this.environmentWatchers[workspacePath]) {
      this.environmentWatchers[workspacePath].close();
    }
    this._closeMockServerWatcher(workspacePath);

    const self = this;
    const { usePolling, interval, binaryInterval } = getPollingOptions(workspacePath, pollingMode);
    // a failure on any one of these means the whole workspace path is unwatchable, so they all
    // restart together with polling forced on
    const restartWithPolling = (fallbackMode) => self.addWatcher(win, workspacePath, fallbackMode);

    this.pendingSetups[workspacePath] = setTimeout(() => {
      delete self.pendingSetups[workspacePath];

      if (win.isDestroyed()) {
        return;
      }

      const watcher = chokidar.watch(workspaceFilePath, {
        ignoreInitial: true,
        persistent: true,
        ignorePermissionErrors: true,
        usePolling,
        interval,
        binaryInterval,
        awaitWriteFinish: {
          stabilityThreshold: 80,
          pollInterval: 10
        }
      });

      watcher.on('change', () => handleWorkspaceFileChange(win, workspacePath));

      // On a recovery rebuild, workspace.yml may have changed while no watcher was running: reload it once
      if (pollingMode) {
        handleWorkspaceFileChange(win, workspacePath);
      }

      addPollingFallback(watcher, {
        watchPath: workspaceFilePath,
        isPolling: usePolling,
        restart: restartWithPolling
      });

      self.watchers[workspacePath] = watcher;

      dotEnvWatcher.addWorkspaceWatcher(win, workspacePath, workspaceUid, pollingMode);
      self._addMockServerWatcher(win, workspacePath, workspaceUid, pollingMode);

      if (fs.existsSync(environmentsDir)) {
        const envWatcher = chokidar.watch(path.join(environmentsDir, `*.yml`), {
          // On a recovery rebuild, replay existing files so edits made while no watcher was running show up
          ignoreInitial: !pollingMode,
          persistent: true,
          ignorePermissionErrors: true,
          usePolling,
          interval,
          binaryInterval,
          awaitWriteFinish: {
            stabilityThreshold: 100,
            pollInterval: 10
          }
        });

        envWatcher.on('add', (pathname) => {
          handleGlobalEnvironmentFileAdd(win, pathname, workspacePath, workspaceUid);
        });

        envWatcher.on('change', (pathname) => {
          handleGlobalEnvironmentFileChange(win, pathname, workspacePath, workspaceUid);
        });

        envWatcher.on('unlink', (pathname) => {
          handleGlobalEnvironmentFileUnlink(win, pathname, workspaceUid);
        });

        addPollingFallback(envWatcher, {
          watchPath: environmentsDir,
          isPolling: usePolling,
          restart: restartWithPolling
        });

        self.environmentWatchers[workspacePath] = envWatcher;
      } else {
        const dirWatcher = chokidar.watch(environmentsDir, {
          ignoreInitial: false,
          persistent: true,
          ignorePermissionErrors: true,
          usePolling,
          interval,
          binaryInterval,
          depth: 0
        });

        dirWatcher.on('addDir', () => {
          dirWatcher.close();
          self.addWatcher(win, workspacePath, pollingMode);
        });

        addPollingFallback(dirWatcher, {
          watchPath: environmentsDir,
          isPolling: usePolling,
          restart: restartWithPolling
        });

        self.environmentWatchers[workspacePath] = dirWatcher;
      }
    }, 100);
  }

  removeWatcher(workspacePath) {
    try {
      this._cancelPendingSetup(workspacePath);
      if (this.watchers[workspacePath]) {
        this.watchers[workspacePath].close();
        delete this.watchers[workspacePath];
      }
      if (this.environmentWatchers[workspacePath]) {
        this.environmentWatchers[workspacePath].close();
        delete this.environmentWatchers[workspacePath];
      }
      this._closeMockServerWatcher(workspacePath);
      dotEnvWatcher.removeWorkspaceWatcher(workspacePath);
    } catch (error) {
      console.error('Error removing workspace watcher:', error);
    }
  }

  hasWatcher(workspacePath) {
    return Boolean(this.watchers[workspacePath]);
  }

  closeAllWatchers() {
    const pending = [];
    const collect = (watcher) => {
      try {
        const result = watcher?.close();
        if (result && typeof result.then === 'function') pending.push(result);
      } catch (err) {}
    };

    for (const workspacePath of Object.keys(this.pendingSetups)) this._cancelPendingSetup(workspacePath);

    for (const [watchPath, watcher] of Object.entries(this.watchers)) collect(watcher);
    this.watchers = {};

    for (const [watchPath, watcher] of Object.entries(this.environmentWatchers)) collect(watcher);
    this.environmentWatchers = {};

    for (const workspacePath of Object.keys(this.mockServerWatchers)) {
      this._closeMockServerWatcher(workspacePath);
    }

    const dotEnvResult = dotEnvWatcher.closeAll();
    if (dotEnvResult && typeof dotEnvResult.then === 'function') pending.push(dotEnvResult);

    return Promise.allSettled(pending);
  }
}

module.exports = WorkspaceWatcher;
