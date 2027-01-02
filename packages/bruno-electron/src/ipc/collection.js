const _ = require('lodash');
const fs = require('fs');
const fsExtra = require('fs-extra');
const os = require('os');
const crypto = require('crypto');
const path = require('path');
const archiver = require('archiver');
const extractZip = require('extract-zip');
const AdmZip = require('adm-zip');
const { ipcMain, shell, dialog, app } = require('electron');
const {
  parseRequest,
  stringifyRequest,
  parseRequestViaWorker,
  stringifyRequestViaWorker,
  parseCollection,
  stringifyCollection,
  parseFolder,
  stringifyFolder,
  stringifyEnvironment,
  parseEnvironment,
  DEFAULT_COLLECTION_FORMAT
} = require('@usebruno/filestore');
const { utils } = require('@usebruno/common');
const { resolveEnvironmentInheritance, getFilenameWithFormat } = require('@usebruno/common/utils');
const brunoConverters = require('@usebruno/converters');
const { postmanToBruno } = brunoConverters;
const { cookiesStore } = require('../store/cookies');
const { parseLargeRequestWithRedaction } = require('../utils/parse');
const { getWsClient } = require('../ipc/network/ws-event-handlers');
const { hasSubDirectories } = require('../utils/filesystem');
const { readCollectionForApiSpec } = require('../utils/collection-reader');
const { exportCollectionYaml } = require('./collection-export');
const { transformProxyConfig } = require('@usebruno/requests');

const {
  DEFAULT_GITIGNORE,
  writeFile,
  writeFileUnique,
  mkdirUnique,
  getUniqueRenamePath,
  getUniqueTargetPath,
  copyPathTo,
  canonicalPath,
  withDirLock,
  hasBruExtension,
  isDirectory,
  createDirectory,
  sanitizeName,
  isWSLPath,
  safeToRename,
  isWindowsOS,
  hasRequestExtension,
  getCollectionFormat,
  searchForRequestFiles,
  validateName,
  getCollectionStats,
  sizeInMB,
  safeWriteFileSync,
  removePath,
  moveCollectionDirectory,
  getPaths,
  generateUniqueName,
  isValidDotEnvFilename,
  withFileLock,
  removeGitMetadata,
  posixifyPath
} = require('../utils/filesystem');
const { getCollectionConfigFile, openCollection, openCollectionsByPathname, registerScratchCollectionPath } = require('../app/collections');
const { generateUidBasedOnHash, stringifyJson, safeStringifyJSON, safeParseJSON } = require('../utils/common');
const { isValidNpmPackageName, runNpmInstall } = require('../utils/install-packages');
const { waitForShellEnv } = require('../store/shell-env-state');
const { moveRequestUid, deleteRequestUid, syncExampleUidsCache } = require('../cache/requestUids');
const { deleteCookiesForDomain, getDomainsWithCookies, addCookieForDomain, modifyCookieForDomain, parseCookieString, createCookieString, deleteCookie } = require('../utils/cookies');
const EnvironmentSecretsStore = require('../store/env-secrets');
const CollectionSecurityStore = require('../store/collection-security');
const snapshotManager = require('../services/snapshot');
const { transientManager } = require('../services/transient');
const interpolateVars = require('./network/interpolate-vars');
const { interpolateString } = require('./network/interpolate-string');
const { getEnvVars, getTreePathFromCollectionToItem, mergeVars, parseBruFileMeta, hydrateRequestWithUuid, transformRequestToSaveToFilesystem } = require('../utils/collection');
const { getProcessEnvVars } = require('../store/process-env');
const { setBrunoConfig } = require('../store/bruno-config');
const { getOAuth2TokenUsingAuthorizationCode, getOAuth2TokenUsingClientCredentials, getOAuth2TokenUsingPasswordCredentials, getOAuth2TokenUsingImplicitGrant, refreshOauth2Token } = require('../utils/oauth2');
const { getCertsAndProxyConfig } = require('./network/cert-utils');
const collectionWatcher = require('../app/collection-watcher');
const { transformBrunoConfigBeforeSave, transformBrunoConfigAfterRead } = require('../utils/transformBrunoConfig');
const { REQUEST_TYPES } = require('../utils/constants');
const { cancelOAuth2AuthorizationRequest, isOauth2AuthorizationRequestInProgress } = require('../utils/oauth2-protocol-handler');
const { findUniqueFolderName } = require('../utils/collection-import');
const { renameEnvironmentExtendsReferences } = require('../utils/environments');
const { saveSpecAndUpdateMetadata, cleanupSpecFilesForCollection } = require('./openapi-sync');
const { approveOpenApiSyncSource } = require('./openapi-sync-sources');
const { recordRecentCollectionsOpened, recordRecentCollectionRemoved, removeGoneRecentCollections, updateRecentCollectionPath, updateRecentCollectionName } = require('../app/recent-collections');
const {
  validateWorkspacePath,
  normalizeCollectionEntry,
  addCollectionToWorkspace,
  removeCollectionFromWorkspace,
  isCollectionInAnyOpenWorkspace
} = require('../utils/workspace-config');

const environmentSecretsStore = new EnvironmentSecretsStore();
const collectionSecurityStore = new CollectionSecurityStore();

// size and file count limits to determine whether the bru files in the collection should be loaded asynchronously or not.
const MAX_COLLECTION_SIZE_IN_MB = 20;
const MAX_SINGLE_FILE_SIZE_IN_COLLECTION_IN_MB = 5;
const MAX_COLLECTION_FILES_COUNT = 2000;

// Get the prefix used for transient collection directories
const getTransientCollectionPrefix = () => {
  return path.join(transientManager.getDirectoryBase(), 'bruno-');
};

// Get the prefix used for scratch collection directories
const getTransientScratchPrefix = () => {
  return path.join(transientManager.getDirectoryBase(), 'bruno-scratch-');
};

// Check if a path is within the transient directory
const isTransientPath = (filePath) => {
  const normalizedFilePath = path.normalize(filePath);
  const transientBase = transientManager.getDirectoryBase();
  return normalizedFilePath.startsWith(transientBase + path.sep) || normalizedFilePath === transientBase;
};

const envHasSecrets = (environment = {}) => {
  const secrets = _.filter(environment.variables, (v) => v.secret);

  return secrets && secrets.length > 0;
};

const findCollectionPathByItemPath = (filePath) => {
  const normalizedFilePath = path.normalize(filePath);

  if (isTransientPath(normalizedFilePath)) {
    const transientBase = transientManager.getDirectoryBase();
    const transientDirName = path.relative(transientBase, normalizedFilePath).split(path.sep)[0];
    if (!transientDirName) return null;

    const transientDirPath = path.join(transientBase, transientDirName);
    const metadataPath = path.join(transientDirPath, 'metadata.json');
    try {
      const metadataContent = fs.readFileSync(metadataPath, 'utf8');
      const metadata = JSON.parse(metadataContent);

      if (metadata.type === 'scratch') {
        return transientDirPath;
      }

      if (metadata.collectionPath) {
        return metadata.collectionPath;
      }
    } catch (error) {
      return null;
    }
    return null;
  }

  const allCollectionPaths = collectionWatcher.getAllWatcherPaths();
  // Find the collection path that contains this file
  // Sort by length descending to find the most specific (deepest) match first
  const sortedPaths = allCollectionPaths.sort((a, b) => b.length - a.length);

  for (const collectionPath of sortedPaths) {
    const normalizedCollectionPath = path.normalize(collectionPath);
    if (normalizedFilePath.startsWith(normalizedCollectionPath + path.sep) || normalizedFilePath === normalizedCollectionPath) {
      return collectionPath;
    }
  }

  return null;
};

const validatePathIsInsideCollection = (filePath) => {
  const collectionPath = findCollectionPathByItemPath(filePath);

  if (!collectionPath) {
    throw new Error(`Path: ${filePath} should be inside a collection`);
  }
};

const resolveEnvironmentFilePath = (collectionPathname, environmentName, format) => {
  validatePathIsInsideCollection(collectionPathname);

  const envDirPath = path.join(collectionPathname, 'environments');
  const envFilePath = path.join(envDirPath, `${environmentName}.${format}`);

  if (path.dirname(path.resolve(envFilePath)) !== path.resolve(envDirPath)) {
    throw new Error(`environment: ${environmentName} is not a valid environment name`);
  }

  return envFilePath;
};

const registerRendererEventHandlers = (mainWindow, watcher) => {
  // create collection
  ipcMain.handle(
    'renderer:create-collection',
    async (event, collectionName, collectionFolderName, collectionLocation, options = {}) => {
      try {
        const format = options.format || DEFAULT_COLLECTION_FORMAT;
        collectionFolderName = sanitizeName(collectionFolderName);

        if (!validateName(collectionFolderName)) {
          throw new Error(utils.validateNameError(collectionFolderName));
        }

        // Reuse an existing empty directory; suffix the name if it's non-empty.
        // Create it when the directory doesn't exist.
        const desiredPath = path.join(collectionLocation, collectionFolderName);
        let dirPath;
        if (fs.existsSync(desiredPath)) {
          const isEmpty = fs.readdirSync(desiredPath).length === 0;
          if (isEmpty) {
            dirPath = desiredPath;
          } else {
            ({ pathname: dirPath } = await mkdirUnique(collectionLocation, collectionFolderName));
          }
        } else {
          dirPath = desiredPath;
          await createDirectory(dirPath);
        }

        const uid = generateUidBasedOnHash(dirPath);
        let brunoConfig = {
          version: '1',
          name: collectionName,
          type: 'collection',
          ignore: ['node_modules', '.git']
        };

        if (format === 'yml') {
          const collectionRoot = {
            meta: {
              name: collectionName
            }
          };
          brunoConfig = {
            opencollection: '1.0.0',
            name: collectionName,
            type: 'collection',
            ignore: ['node_modules', '.git']
          };
          const content = stringifyCollection(collectionRoot, brunoConfig, { format });
          await writeFile(path.join(dirPath, 'opencollection.yml'), content);
        } else if (format === 'bru') {
          const content = await stringifyJson(brunoConfig);
          await writeFile(path.join(dirPath, 'bruno.json'), content);
        } else {
          throw new Error(`Invalid format: ${format}`);
        }

        await writeFile(path.join(dirPath, '.gitignore'), DEFAULT_GITIGNORE);

        let persistedConfig = await getCollectionConfigFile(dirPath);
        persistedConfig = await transformBrunoConfigAfterRead(persistedConfig, dirPath);

        const { size, filesCount } = await getCollectionStats(dirPath);
        persistedConfig.size = size;
        persistedConfig.filesCount = filesCount;

        mainWindow.webContents.send('main:collection-opened', dirPath, uid, persistedConfig);
        ipcMain.emit('main:collection-opened', mainWindow, dirPath, uid, persistedConfig);
        recordRecentCollectionsOpened([{ path: dirPath, name: persistedConfig.name }]);
      } catch (error) {
        return Promise.reject(error);
      }
    }
  );
  // clone collection
  ipcMain.handle(
    'renderer:clone-collection',
    async (event, collectionName, collectionFolderName, collectionLocation, previousPath) => {
      collectionFolderName = sanitizeName(collectionFolderName);

      if (!validateName(collectionFolderName)) {
        throw new Error(utils.validateNameError(collectionFolderName));
      }

      // resolve name collisions silently with a numeric suffix.
      const { pathname: dirPath } = await mkdirUnique(collectionLocation, collectionFolderName);
      const uid = generateUidBasedOnHash(dirPath);
      const format = getCollectionFormat(previousPath);
      let brunoConfig;

      if (format === 'yml') {
        const configFilePath = path.join(previousPath, 'opencollection.yml');
        const content = fs.readFileSync(configFilePath, 'utf8');
        const {
          brunoConfig: parsedBrunoConfig,
          collectionRoot
        } = parseCollection(content, { format });

        brunoConfig = parsedBrunoConfig;
        brunoConfig.name = collectionName;

        const newContent = stringifyCollection(collectionRoot, brunoConfig, { format });
        await writeFile(path.join(dirPath, 'opencollection.yml'), newContent);
      } else if (format === 'bru') {
        const configFilePath = path.join(previousPath, 'bruno.json');
        const content = fs.readFileSync(configFilePath, 'utf8');
        brunoConfig = JSON.parse(content);
        brunoConfig.name = collectionName;
        const newContent = await stringifyJson(brunoConfig);
        await writeFile(path.join(dirPath, 'bruno.json'), newContent);
      } else {
        throw new Error(`Invalid collectionformat: ${format}`);
      }

      // Now copy all the files matching the collection's filetype along with the dir
      const files = searchForRequestFiles(previousPath);

      for (const sourceFilePath of files) {
        const relativePath = path.relative(previousPath, sourceFilePath);
        const newFilePath = path.join(dirPath, relativePath);

        // skip if the file is opencollection.yml or bruno.json at the root of the collection
        const isRootConfigFile = (path.basename(sourceFilePath) === 'opencollection.yml' || path.basename(sourceFilePath) === 'bruno.json')
          && path.dirname(sourceFilePath) === previousPath;

        if (isRootConfigFile) {
          continue;
        }

        // handle dir of files
        fs.mkdirSync(path.dirname(newFilePath), { recursive: true });
        // copy each files
        fs.copyFileSync(sourceFilePath, newFilePath);
      }

      const { size, filesCount } = await getCollectionStats(dirPath);
      brunoConfig.size = size;
      brunoConfig.filesCount = filesCount;

      mainWindow.webContents.send('main:collection-opened', dirPath, uid, brunoConfig);
      ipcMain.emit('main:collection-opened', mainWindow, dirPath, uid, brunoConfig);
      recordRecentCollectionsOpened([{ path: dirPath, name: brunoConfig.name }]);

      return { pathname: dirPath, name: path.basename(dirPath) };
    }
  );

  // move an external collection into the workspace's directory
  ipcMain.handle(
    'renderer:move-collection-to-workspace',
    async (event, { workspacePath, collectionPath, collectionUid, collectionName }) => {
      validateWorkspacePath(workspacePath);

      if (!collectionPath || !isDirectory(collectionPath)) {
        throw new Error(`Collection: ${collectionPath} does not exist`);
      }

      // resolve a collision-free target folder inside `<workspace>/collections`
      const collectionsDir = path.join(workspacePath, 'collections');
      if (!fs.existsSync(collectionsDir)) {
        await createDirectory(collectionsDir);
      }

      let folderName = sanitizeName(path.basename(collectionPath));
      if (fs.existsSync(path.join(collectionsDir, folderName))) {
        const uniqueName = await findUniqueFolderName(folderName, collectionsDir);
        folderName = sanitizeName(uniqueName);
      }
      const newPath = path.join(collectionsDir, folderName);

      if (path.normalize(collectionPath) === path.normalize(newPath)) {
        throw new Error('Collection is already inside the workspace');
      }

      // tear down the old watcher before moving the collection directory
      if (watcher && mainWindow) {
        watcher.removeWatcher(collectionPath, mainWindow, collectionUid);
        getWsClient()?.closeForCollection(collectionUid);
      }
      await require('./mount').unmount(collectionUid).catch(() => {});

      // move the collection directory into the workspace
      try {
        await moveCollectionDirectory(collectionPath, newPath);
      } catch (error) {
        // reopen the collection at the original path
        if (watcher && mainWindow && fs.existsSync(collectionPath)) {
          try {
            await openCollection(mainWindow, watcher, collectionPath);
          } catch (err) {
            console.error('Failed to restore collection after move failure:', err);
          }
        }
        throw error;
      }

      // remap request uids so request identity survives the move
      try {
        const movedRequestFiles = searchForRequestFiles(newPath);
        for (const newFilePath of movedRequestFiles) {
          const oldFilePath = newFilePath.replace(newPath, collectionPath);
          moveRequestUid(oldFilePath, newFilePath);
        }
      } catch (error) {
        console.error('Error remapping request uids after move:', error);
      }

      try {
        require('./mount').moveCollectionIndex(collectionPath, newPath);
      } catch (error) {
        console.error('Error moving the file cache after move:', error);
      }

      // Register the collection at its new path in workspace.yml
      try {
        await addCollectionToWorkspace(
          workspacePath,
          normalizeCollectionEntry(workspacePath, {
            name: collectionName,
            path: newPath
          })
        );
      } catch (error) {
        console.error('Failed to register collection in workspace.yml:', error);
        try {
          await moveCollectionDirectory(newPath, collectionPath);
          const restoredRequestFiles = searchForRequestFiles(collectionPath);
          for (const restoredFilePath of restoredRequestFiles) {
            const movedFilePath = restoredFilePath.replace(collectionPath, newPath);
            moveRequestUid(movedFilePath, restoredFilePath);
          }
        } catch (rollbackError) {
          console.error('Failed to roll back collection move:', rollbackError);
        }
        if (watcher && mainWindow && fs.existsSync(collectionPath)) {
          try {
            await openCollection(mainWindow, watcher, collectionPath);
          } catch (err) {
            console.error('Failed to restore collection after rollback:', err);
          }
        }
        throw error;
      }

      // remove the stale workspace.yml entry
      try {
        await removeCollectionFromWorkspace(workspacePath, collectionPath);
      } catch (error) {
        console.error('Error cleaning up old workspace.yml entry after move:', error);
      }

      // update the recently opened collections store to point at the new location
      try {
        const LastOpenedCollections = require('../store/last-opened-collections');
        const lastOpenedCollections = new LastOpenedCollections();
        lastOpenedCollections.remove(collectionPath);
        lastOpenedCollections.add(newPath);
      } catch (error) {
        console.error('Error updating last opened collections after move:', error);
      }

      updateRecentCollectionPath(collectionPath, newPath);

      // process env cleanup for the old uid
      try {
        const { clearCollectionWorkspace } = require('../store/process-env');
        clearCollectionWorkspace(collectionUid);
      } catch (error) {
        console.error('Error clearing collection workspace mapping after move:', error);
      }

      return {
        newPath,
        newUid: generateUidBasedOnHash(newPath),
        folderName
      };
    }
  );

  // rename collection
  ipcMain.handle('renderer:rename-collection', async (event, newName, collectionPathname) => {
    try {
      const format = getCollectionFormat(collectionPathname);

      if (format === 'yml') {
        const configFilePath = path.join(collectionPathname, 'opencollection.yml');
        const content = fs.readFileSync(configFilePath, 'utf8');
        const {
          brunoConfig,
          collectionRoot
        } = parseCollection(content, { format: 'yml' });

        brunoConfig.name = newName;

        const newContent = stringifyCollection(collectionRoot, brunoConfig, { format: 'yml' });
        await writeFile(path.join(collectionPathname, 'opencollection.yml'), newContent);
      } else if (format === 'bru') {
        const configFilePath = path.join(collectionPathname, 'bruno.json');
        const content = fs.readFileSync(configFilePath, 'utf8');
        const brunoConfig = JSON.parse(content);
        brunoConfig.name = newName;
        const newContent = await stringifyJson(brunoConfig);
        await writeFile(path.join(collectionPathname, 'bruno.json'), newContent);
      } else {
        throw new Error(`Invalid format: ${format}`);
      }

      mainWindow.webContents.send('main:collection-renamed', {
        collectionPathname,
        newName
      });
      updateRecentCollectionName(collectionPathname, newName);
    } catch (error) {
      return Promise.reject(error);
    }
  });

  ipcMain.handle('renderer:save-folder-root', async (event, folder) => {
    try {
      const { name: folderName, root: folderRoot = {}, folderPathname, collectionPathname } = folder;

      validatePathIsInsideCollection(folderPathname);

      const format = getCollectionFormat(collectionPathname);
      const folderFilePath = path.join(folderPathname, `folder.${format}`);

      if (!folderRoot.meta) {
        folderRoot.meta = {
          name: folderName
        };
      }

      const content = await stringifyFolder(folderRoot, { format });
      await writeFile(folderFilePath, content);
    } catch (error) {
      return Promise.reject(error);
    }
  });

  // save collection root
  ipcMain.handle('renderer:save-collection-root', async (event, collectionPathname, collectionRoot, brunoConfig) => {
    try {
      validatePathIsInsideCollection(collectionPathname);

      const format = getCollectionFormat(collectionPathname);
      const filename = format === 'yml' ? 'opencollection.yml' : 'collection.bru';
      const content = await stringifyCollection(collectionRoot, brunoConfig, { format });

      const filePath = path.join(collectionPathname, filename);
      const existing = fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf8') : null;
      if (content === existing) return; // skip write if content unchanged
      await writeFile(filePath, content);
    } catch (error) {
      console.error('Error in save-collection-root:', error);
      return Promise.reject(error);
    }
  });

  // new request
  ipcMain.handle('renderer:new-request', async (event, pathname, request) => {
    try {
      const collectionPath = findCollectionPathByItemPath(pathname);
      if (!collectionPath) {
        throw new Error('Collection not found for the given pathname');
      }
      const format = getCollectionFormat(collectionPath);

      // For the actual filename part, we want to be strict
      const baseFilename = request?.filename?.replace(`.${format}`, '');
      if (!validateName(baseFilename)) {
        throw new Error(`${request.filename} is not a valid filename`);
      }
      validatePathIsInsideCollection(pathname);

      const content = await stringifyRequestViaWorker(request, { format });
      // Resolve filename collisions silently and atomically (race-safe).
      // Returns the path actually created so the renderer can target the right tab.
      const { pathname: createdPathname, filename } = await writeFileUnique(
        path.dirname(pathname),
        baseFilename,
        format,
        content
      );
      return { pathname: createdPathname, filename };
    } catch (error) {
      return Promise.reject(error);
    }
  });

  // save request
  ipcMain.handle('renderer:save-request', async (event, pathname, request, format) => {
    try {
      if (!fs.existsSync(pathname)) {
        throw new Error(`path: ${pathname} does not exist`);
      }

      validatePathIsInsideCollection(pathname);

      // Sync example UIDs cache to maintain consistency when examples are added/deleted/reordered
      syncExampleUidsCache(pathname, request.examples);

      const content = await stringifyRequestViaWorker(request, { format });
      await writeFile(pathname, content);
    } catch (error) {
      return Promise.reject(error);
    }
  });

  ipcMain.handle('renderer:save-transient-request', async (event, { sourcePathname, targetDirname, targetFilename, request, format, sourceFormat }) => {
    try {
      if (!fs.existsSync(sourcePathname)) {
        throw new Error(`Source path: ${sourcePathname} does not exist`);
      }

      if (!fs.existsSync(targetDirname)) {
        throw new Error(`Target directory: ${targetDirname} does not exist`);
      }

      validatePathIsInsideCollection(targetDirname);

      const collectionPath = findCollectionPathByItemPath(targetDirname);
      if (!collectionPath) {
        throw new Error('Could not determine collection for target directory');
      }
      const targetFormat = getCollectionFormat(collectionPath);

      const filename = targetFilename || path.basename(sourcePathname);
      const filenameWithoutExt = filename.replace(/\.(bru|yml)$/, '');

      if (!validateName(filenameWithoutExt)) {
        throw new Error(`${filenameWithoutExt} is not a valid filename`);
      }

      const actualSourceFormat = sourceFormat || 'yml';
      const needsConversion = actualSourceFormat !== targetFormat;

      let finalContent;
      if (needsConversion) {
        const { parseRequest, stringifyRequest } = require('@usebruno/filestore');
        const sourceContent = await fs.promises.readFile(sourcePathname, 'utf8');
        const parsedRequest = parseRequest(sourceContent, { format: actualSourceFormat });
        const mergedRequest = { ...parsedRequest, ...request };
        syncExampleUidsCache(sourcePathname, mergedRequest.examples);
        finalContent = stringifyRequest(mergedRequest, { format: targetFormat });
      } else {
        syncExampleUidsCache(sourcePathname, request.examples);
        finalContent = await stringifyRequestViaWorker(request, { format: targetFormat });
      }

      // Resolve collisions silently with a numeric suffix instead of erroring.
      const { pathname: targetPathname } = await writeFileUnique(targetDirname, filenameWithoutExt, targetFormat, finalContent);
      return { newPathname: targetPathname };
    } catch (error) {
      return Promise.reject(error);
    }
  });

  // save multiple requests
  ipcMain.handle('renderer:save-multiple-requests', async (event, requestsToSave) => {
    try {
      for (const r of requestsToSave) {
        const request = r.item;
        const pathname = r.pathname;

        if (!fs.existsSync(pathname)) {
          throw new Error(`path: ${pathname} does not exist`);
        }

        validatePathIsInsideCollection(pathname);

        syncExampleUidsCache(pathname, request.examples);

        const content = await stringifyRequestViaWorker(request, { format: r.format });
        await writeFile(pathname, content);
      }
    } catch (error) {
      return Promise.reject(error);
    }
  });

  ipcMain.handle('renderer:save-file', async (event, pathname, content) => {
    try {
      validatePathIsInsideCollection(pathname);

      if (!fs.existsSync(pathname)) {
        throw new Error(`path: ${pathname} does not exist`);
      }

      await writeFile(pathname, content);
    } catch (error) {
      return Promise.reject(error);
    }
  });

  // Helper: Parse file content based on scope type
  const parseFileByType = async (fileContent, scopeType, format) => {
    switch (scopeType) {
      case 'request':
        return await parseRequestViaWorker(fileContent, { format });
      case 'folder':
        return parseFolder(fileContent, { format });
      case 'collection':
        return parseCollection(fileContent, { format });
      default:
        throw new Error(`Invalid scope type: ${scopeType}`);
    }
  };

  const stringifyByType = async (data, scopeType, collectionRoot, format) => {
    switch (scopeType) {
      case 'request':
        return await stringifyRequestViaWorker(data, { format });
      case 'folder':
        return stringifyFolder(data, { format });
      case 'collection':
        return stringifyCollection(collectionRoot, data, { format });
      default:
        throw new Error(`Invalid scope type: ${scopeType}`);
    }
  };

  // Helper: Update or create variable in array
  const updateOrCreateVariable = (variables, variable) => {
    const existingVar = variables.find((v) => v.name === variable.name);

    if (existingVar) {
      // Update existing variable
      return variables.map((v) => (v.name === variable.name ? variable : v));
    }

    // Create new variable
    return [...variables, variable];
  };

  // update variable in request/folder/collection file
  ipcMain.handle('renderer:update-variable-in-file', async (event, pathname, variable, scopeType, collectionRoot, format) => {
    try {
      validatePathIsInsideCollection(pathname);

      if (!fs.existsSync(pathname)) {
        throw new Error(`path: ${pathname} does not exist`);
      }

      // Read and parse the file
      const fileContent = fs.readFileSync(pathname, 'utf8');
      const parsedData = await parseFileByType(fileContent, scopeType, format);

      // Update the specific variable or create it if it doesn't exist
      const varsPath = 'request.vars.req';
      const variables = _.get(parsedData, varsPath, []);
      const updatedVariables = updateOrCreateVariable(variables, variable);

      _.set(parsedData, varsPath, updatedVariables);

      const content = await stringifyByType(parsedData, scopeType, collectionRoot, format);
      await writeFile(pathname, content);
    } catch (error) {
      return Promise.reject(error);
    }
  });

  // create environment
  ipcMain.handle('renderer:create-environment', async (event, collectionPathname, name, variables, color, inheritedEnvironmentName) => {
    try {
      validatePathIsInsideCollection(collectionPathname);

      const envDirPath = path.join(collectionPathname, 'environments');
      if (!fs.existsSync(envDirPath)) {
        await createDirectory(envDirPath);
      }

      const format = getCollectionFormat(collectionPathname);

      // Get existing environment files to generate unique name
      const existingFiles = fs.existsSync(envDirPath) ? fs.readdirSync(envDirPath) : [];
      const existingEnvNames = existingFiles
        .filter((file) => file.endsWith(`.${format}`))
        .map((file) => path.basename(file, `.${format}`));

      // Generate unique name based on existing environment files
      const sanitizedName = sanitizeName(name);
      const uniqueName = generateUniqueName(sanitizedName, (name) => existingEnvNames.includes(name));

      const envFilePath = path.join(envDirPath, `${uniqueName}.${format}`);

      const environment = {
        name: uniqueName,
        variables: variables || [],
        color
      };

      if (inheritedEnvironmentName) {
        environment.extends = inheritedEnvironmentName;
      }

      if (envHasSecrets(environment)) {
        environmentSecretsStore.storeEnvSecrets(collectionPathname, environment);
      }

      const content = await stringifyEnvironment(environment, { format });

      await writeFile(envFilePath, content);
    } catch (error) {
      return Promise.reject(error);
    }
  });

  // save environment
  ipcMain.handle('renderer:save-environment', async (event, collectionPathname, environment) => {
    try {
      const format = getCollectionFormat(collectionPathname);
      const envFilePath = resolveEnvironmentFilePath(collectionPathname, environment.name, format);

      const envDirPath = path.dirname(envFilePath);
      if (!fs.existsSync(envDirPath)) {
        await createDirectory(envDirPath);
      }

      if (!fs.existsSync(envFilePath)) {
        throw new Error(`environment: ${envFilePath} does not exist`);
      }

      // Serialize concurrent saves to the same env file. Without the lock the
      // read-then-write pattern below can interleave: writer A reads pre-A state,
      // writer B reads pre-A state, B writes B-content, A writes A-content —
      // dropping B's update. Rapid scripted `bru.setEnvVar(..., {persist:true})`
      // calls (e.g. across folder-run requests) hit this without serialization.
      await withFileLock(envFilePath, async () => {
        if (envHasSecrets(environment)) {
          environmentSecretsStore.storeEnvSecrets(collectionPathname, environment);
        }

        const content = await stringifyEnvironment(environment, { format });
        const existing = fs.readFileSync(envFilePath, 'utf8');
        if (content === existing) return; // skip write if content unchanged
        await writeFile(envFilePath, content);
      });
    } catch (error) {
      return Promise.reject(error);
    }
  });

  // rename environment
  ipcMain.handle('renderer:rename-environment', async (event, collectionPathname, environmentName, newName) => {
    try {
      const format = getCollectionFormat(collectionPathname);
      const envFilePath = resolveEnvironmentFilePath(collectionPathname, environmentName, format);

      if (!fs.existsSync(envFilePath)) {
        throw new Error(`environment: ${envFilePath} does not exist`);
      }

      const newEnvFilePath = resolveEnvironmentFilePath(collectionPathname, newName, format);
      if (!safeToRename(envFilePath, newEnvFilePath)) {
        throw new Error(`environment: ${newEnvFilePath} already exists`);
      }

      moveRequestUid(envFilePath, newEnvFilePath);
      fs.renameSync(envFilePath, newEnvFilePath);

      // only the yml format persists the name; bru derives it from the filename
      if (format === 'yml') {
        await withFileLock(newEnvFilePath, async () => {
          const environment = parseEnvironment(fs.readFileSync(newEnvFilePath, 'utf8'), { format });
          if (environment.name === newName) return;

          environment.name = newName;
          await writeFile(newEnvFilePath, stringifyEnvironment(environment, { format }));
        });
      }

      environmentSecretsStore.renameEnvironment(collectionPathname, environmentName, newName);

      await renameEnvironmentExtendsReferences({
        environmentsDirPath: path.join(collectionPathname, 'environments'),
        format,
        oldName: environmentName,
        newName
      });
    } catch (error) {
      return Promise.reject(error);
    }
  });

  // delete environment
  ipcMain.handle('renderer:delete-environment', async (event, collectionPathname, environmentName) => {
    try {
      const format = getCollectionFormat(collectionPathname);
      const envFilePath = resolveEnvironmentFilePath(collectionPathname, environmentName, format);
      if (!fs.existsSync(envFilePath)) {
        throw new Error(`environment: ${envFilePath} does not exist`);
      }

      fs.unlinkSync(envFilePath);

      environmentSecretsStore.deleteEnvironment(collectionPathname, environmentName);
    } catch (error) {
      return Promise.reject(error);
    }
  });

  // Save .env file variables for collection
  ipcMain.handle('renderer:save-dotenv-variables', async (event, collectionPathname, variables, filename = '.env') => {
    try {
      if (!isValidDotEnvFilename(filename)) {
        throw new Error('Invalid .env filename');
      }

      validatePathIsInsideCollection(collectionPathname);

      const dotEnvPath = path.join(collectionPathname, filename);
      const content = fs.existsSync(dotEnvPath)
        ? utils.patchDotenv(fs.readFileSync(dotEnvPath, 'utf8'), variables)
        : utils.jsonToDotenv(variables);
      await writeFile(dotEnvPath, content);

      return { success: true };
    } catch (error) {
      console.error('Error saving .env file:', error);
      return Promise.reject(error);
    }
  });

  // Save .env file raw content for collection
  ipcMain.handle('renderer:save-dotenv-raw', async (event, collectionPathname, content, filename = '.env') => {
    try {
      if (!isValidDotEnvFilename(filename)) {
        throw new Error('Invalid .env filename');
      }

      validatePathIsInsideCollection(collectionPathname);

      const dotEnvPath = path.join(collectionPathname, filename);
      await writeFile(dotEnvPath, content);
      return { success: true };
    } catch (error) {
      console.error('Error saving .env file:', error);
      return Promise.reject(error);
    }
  });

  // Create .env file for collection
  ipcMain.handle('renderer:create-dotenv-file', async (event, collectionPathname, filename = '.env') => {
    try {
      if (!isValidDotEnvFilename(filename)) {
        throw new Error('Invalid .env filename');
      }

      validatePathIsInsideCollection(collectionPathname);

      const dotEnvPath = path.join(collectionPathname, filename);

      if (fs.existsSync(dotEnvPath)) {
        throw new Error(`${filename} file already exists`);
      }

      await writeFile(dotEnvPath, '');

      return { success: true, filename };
    } catch (error) {
      console.error('Error creating .env file:', error);
      return Promise.reject(error);
    }
  });

  // Delete .env file for collection
  ipcMain.handle('renderer:delete-dotenv-file', async (event, collectionPathname, filename = '.env') => {
    try {
      if (!isValidDotEnvFilename(filename)) {
        throw new Error('Invalid .env filename');
      }

      validatePathIsInsideCollection(collectionPathname);

      const dotEnvPath = path.join(collectionPathname, filename);

      if (!fs.existsSync(dotEnvPath)) {
        throw new Error(`${filename} file does not exist`);
      }

      fs.unlinkSync(dotEnvPath);

      return { success: true };
    } catch (error) {
      console.error('Error deleting .env file:', error);
      return Promise.reject(error);
    }
  });

  // save the environment this environment inherits its variables from
  ipcMain.handle('renderer:save-environment-extends', async (event, collectionPathname, environmentName, inheritedEnvironmentName) => {
    try {
      const format = getCollectionFormat(collectionPathname);
      const envFilePath = resolveEnvironmentFilePath(collectionPathname, environmentName, format);

      if (!fs.existsSync(envFilePath)) {
        throw new Error(`environment: ${envFilePath} does not exist`);
      }

      await withFileLock(envFilePath, async () => {
        const fileContent = fs.readFileSync(envFilePath, 'utf8');
        const environment = parseEnvironment(fileContent, { format });

        if (inheritedEnvironmentName) {
          environment.extends = inheritedEnvironmentName;
        } else {
          delete environment.extends;
        }

        const updatedContent = stringifyEnvironment(environment, { format });
        await writeFile(envFilePath, updatedContent);
      });
    } catch (error) {
      return Promise.reject(error);
    }
  });

  // update environment color
  ipcMain.handle('renderer:update-environment-color', async (event, collectionPathname, environmentName, color) => {
    try {
      const format = getCollectionFormat(collectionPathname);
      const envFilePath = resolveEnvironmentFilePath(collectionPathname, environmentName, format);

      if (!fs.existsSync(envFilePath)) {
        throw new Error(`environment: ${envFilePath} does not exist`);
      }

      await withFileLock(envFilePath, async () => {
        const fileContent = fs.readFileSync(envFilePath, 'utf8');
        const environment = parseEnvironment(fileContent, { format });
        environment.color = color;
        const updatedContent = stringifyEnvironment(environment, { format });
        await writeFile(envFilePath, updatedContent);
      });
    } catch (error) {
      return Promise.reject(error);
    }
  });

  // Generic environment export handler
  ipcMain.handle('renderer:export-environment', async (event, { environments, environmentType, filePath, exportFormat = 'folder' }) => {
    try {
      if (!filePath || typeof filePath !== 'string' || !path.isAbsolute(filePath)) {
        throw new Error('Export path must be an absolute directory path');
      }
      if (!fs.existsSync(filePath) || !isDirectory(filePath)) {
        throw new Error(`Export path: ${filePath} is not an existing directory`);
      }
      if (environmentType !== 'collection' && environmentType !== 'global') {
        throw new Error(`Unsupported environment type: ${environmentType}`);
      }

      const { app } = require('electron');
      const appVersion = app?.getVersion() || '2.0.0';

      // For single environments and folder exports, include info in each environment
      const environmentWithInfo = (environment) => ({
        name: environment.name,
        variables: environment.variables,
        color: environment.color ?? undefined,
        extends: environment.extends ?? undefined,
        info: {
          type: 'bruno-environment',
          exportedAt: new Date().toISOString(),
          exportedUsing: `Bruno/v${appVersion}`
        }
      });

      if (exportFormat === 'folder') {
        // separate environment json files in folder
        const baseFolderName = `bruno-${environmentType}-environments`;
        const uniqueFolderName = generateUniqueName(baseFolderName, (name) => fs.existsSync(path.join(filePath, name)));
        const exportPath = path.join(filePath, uniqueFolderName);

        fs.mkdirSync(exportPath, { recursive: true });

        for (const environment of environments) {
          const baseFileName = environment.name ? `${environment.name.replace(/[^a-zA-Z0-9-_]/g, '_')}` : 'environment';
          const uniqueFileName = generateUniqueName(baseFileName, (name) => fs.existsSync(path.join(exportPath, `${name}.json`)));
          const fullPath = path.join(exportPath, `${uniqueFileName}.json`);

          const cleanEnv = environmentWithInfo(environment);
          const jsonContent = JSON.stringify(cleanEnv, null, 2);
          await fs.promises.writeFile(fullPath, jsonContent, 'utf8');
        }
      } else if (exportFormat === 'single-file') {
        // all environments in a single file with top-level info and environments array
        const baseFileName = `bruno-${environmentType}-environments`;
        const uniqueFileName = generateUniqueName(baseFileName, (name) => fs.existsSync(path.join(filePath, `${name}.json`)));
        const fullPath = path.join(filePath, `${uniqueFileName}.json`);

        const exportData = {
          info: {
            type: 'bruno-environment',
            exportedAt: new Date().toISOString(),
            exportedUsing: `Bruno/v${appVersion}`
          },
          environments
        };

        const jsonContent = JSON.stringify(exportData, null, 2);
        await fs.promises.writeFile(fullPath, jsonContent, 'utf8');
      } else if (exportFormat === 'single-object') {
        // single environment json file
        if (environments.length !== 1) {
          throw new Error('Single object export requires exactly one environment');
        }

        const environment = environments[0];
        const baseFileName = environment.name ? `${environment.name.replace(/[^a-zA-Z0-9-_]/g, '_')}` : 'environment';
        const uniqueFileName = generateUniqueName(baseFileName, (name) => fs.existsSync(path.join(filePath, `${name}.json`)));
        const fullPath = path.join(filePath, `${uniqueFileName}.json`);
        const jsonContent = JSON.stringify(environmentWithInfo(environment), null, 2);
        await fs.promises.writeFile(fullPath, jsonContent, 'utf8');
      } else {
        throw new Error(`Unsupported export format: ${exportFormat}`);
      }
    } catch (error) {
      return Promise.reject(error);
    }
  });

  // rename item
  ipcMain.handle('renderer:rename-item-name', async (event, { itemPath, newName, collectionPathname }) => {
    try {
      validatePathIsInsideCollection(itemPath);

      if (!fs.existsSync(itemPath)) {
        throw new Error(`path: ${itemPath} does not exist`);
      }

      if (isDirectory(itemPath)) {
        const format = getCollectionFormat(collectionPathname);
        const folderFilePath = path.join(itemPath, `folder.${format}`);
        let folderFileJsonContent;
        if (fs.existsSync(folderFilePath)) {
          const oldFolderFileContent = await fs.promises.readFile(folderFilePath, 'utf8');
          folderFileJsonContent = await parseFolder(oldFolderFileContent, { format });
          folderFileJsonContent.meta.name = newName;
        } else {
          folderFileJsonContent = {
            meta: {
              name: newName
            }
          };
        }

        const folderFileContent = await stringifyFolder(folderFileJsonContent, { format });
        await writeFile(folderFilePath, folderFileContent);

        return;
      }

      const format = getCollectionFormat(collectionPathname);
      if (!hasRequestExtension(itemPath, format)) {
        throw new Error(`path: ${itemPath} is not a valid request file`);
      }

      const data = fs.readFileSync(itemPath, 'utf8');
      const jsonData = parseRequest(data, { format });
      jsonData.name = newName;
      const content = stringifyRequest(jsonData, { format });
      await writeFile(itemPath, content);
    } catch (error) {
      return Promise.reject(error);
    }
  });

  // rename item
  ipcMain.handle('renderer:rename-item-filename', async (event, { oldPath, newPath, newName, newFilename, collectionPathname }) => {
    const tempDir = path.join(os.tmpdir(), `temp-folder-${Date.now()}`);
    const isWindowsOSAndNotWSLPathAndItemHasSubDirectories = isDirectory(oldPath) && isWindowsOS() && !isWSLPath(oldPath) && hasSubDirectories(oldPath);
    try {
      validatePathIsInsideCollection(oldPath);
      validatePathIsInsideCollection(newPath);

      // Check if the old path exists
      if (!fs.existsSync(oldPath)) {
        throw new Error(`path: ${oldPath} does not exist`);
      }

      const format = getCollectionFormat(collectionPathname);

      if (!validateName(newFilename)) {
        throw new Error(`${newFilename} is not a valid filename`);
      }
      const derivedFilename = isDirectory(oldPath) ? newFilename : `${newFilename}.${format}`;
      newPath = getUniqueRenamePath(oldPath, path.join(path.dirname(oldPath), derivedFilename));

      if (isDirectory(oldPath)) {
        const folderFilePath = path.join(oldPath, `folder.${format}`);
        let folderFileJsonContent;
        if (fs.existsSync(folderFilePath)) {
          const oldFolderFileContent = await fs.promises.readFile(folderFilePath, 'utf8');
          folderFileJsonContent = await parseFolder(oldFolderFileContent, { format });
          folderFileJsonContent.meta.name = newName;
        } else {
          folderFileJsonContent = {
            meta: {
              name: newName
            }
          };
        }

        const folderFileContent = await stringifyFolder(folderFileJsonContent, { format });
        await writeFile(folderFilePath, folderFileContent);

        const requestFilesAtSource = await searchForRequestFiles(oldPath, collectionPathname);

        for (const requestFile of requestFilesAtSource) {
          const newRequestFilePath = requestFile.replace(oldPath, newPath);
          moveRequestUid(requestFile, newRequestFilePath);
        }
        // Preserve the folder's uid across the rename. Otherwise, the watcher's
        // addDir event creates a new uid for the renamed path, resulting in a
        // duplicate folder in the sidebar. This is especially relevant for
        // case-only renames on case-insensitive filesystems.
        moveRequestUid(oldPath, newPath);

        /**
         * If it is windows OS
         * And it is not a WSL path (meaning it is not running in WSL (linux pathtype))
         * And it has sub directories
         * Only then we need to use the temp dir approach to rename the folder
         *
         * Windows OS would sometimes throw error when renaming a folder with sub directories
         * This is an alternative approach to avoid that error
         */
        if (isWindowsOSAndNotWSLPathAndItemHasSubDirectories) {
          await fsExtra.copy(oldPath, tempDir);
          await fsExtra.remove(oldPath);
          await fsExtra.move(tempDir, newPath, { overwrite: true });
          await fsExtra.remove(tempDir);
        } else {
          await fs.renameSync(oldPath, newPath);
        }

        return newPath;
      }

      if (!hasRequestExtension(oldPath, format)) {
        throw new Error(`path: ${oldPath} is not a valid request file`);
      }

      // update name in file and save new copy, then delete old copy
      const data = await fs.promises.readFile(oldPath, 'utf8'); // Use async read
      const jsonData = parseRequest(data, { format });
      jsonData.name = newName;
      moveRequestUid(oldPath, newPath);

      const content = stringifyRequest(jsonData, { format });
      await fs.promises.unlink(oldPath);
      await writeFile(newPath, content);

      return newPath;
    } catch (error) {
      // in case the rename file operations fails, and we see that the temp dir exists
      // and the old path does not exist, we need to restore the data from the temp dir to the old path
      if (isWindowsOSAndNotWSLPathAndItemHasSubDirectories) {
        if (fsExtra.pathExistsSync(tempDir) && !fsExtra.pathExistsSync(oldPath)) {
          try {
            await fsExtra.copy(tempDir, oldPath);
            await fsExtra.remove(tempDir);
          } catch (err) {
            console.error('Failed to restore data to the old path:', err);
          }
        }
      }

      return Promise.reject(error);
    }
  });

  // new folder
  ipcMain.handle('renderer:new-folder', async (event, { pathname, folderData, format }) => {
    const resolvedFolderName = sanitizeName(path.basename(pathname));
    try {
      validatePathIsInsideCollection(pathname);

      // Validate the IPC boundary too. an empty or reserved name must be rejected,
      if (!validateName(resolvedFolderName)) {
        throw new Error(utils.validateNameError(resolvedFolderName));
      }

      const { pathname: createdPath } = await mkdirUnique(path.dirname(pathname), resolvedFolderName);

      const folderFilePath = path.join(createdPath, `folder.${format}`);
      const content = await stringifyFolder(folderData, { format });
      await writeFile(folderFilePath, content);
      return { pathname: createdPath, name: path.basename(createdPath) };
    } catch (error) {
      return Promise.reject(error);
    }
  });

  // delete file/folder
  ipcMain.handle('renderer:delete-item', async (event, pathname, type, collectionPathname) => {
    try {
      validatePathIsInsideCollection(pathname);

      if (type === 'folder') {
        if (!fs.existsSync(pathname)) {
          return Promise.reject(new Error('The directory does not exist'));
        }

        // delete the request uid mappings
        const requestFilesAtSource = await searchForRequestFiles(pathname, collectionPathname);
        for (const requestFile of requestFilesAtSource) {
          deleteRequestUid(requestFile);
        }

        fs.rmSync(pathname, { recursive: true, force: true });
      } else if (['http-request', 'graphql-request', 'grpc-request', 'ws-request'].includes(type)) {
        if (!fs.existsSync(pathname)) {
          return Promise.reject(new Error('The file does not exist'));
        }

        deleteRequestUid(pathname);

        fs.unlinkSync(pathname);
      } else if (type === 'app') {
        // Standalone app items are single files with no per-line uid mapping.
        if (!fs.existsSync(pathname)) {
          return Promise.reject(new Error('The file does not exist'));
        }

        fs.unlinkSync(pathname);
      } else {
        return Promise.reject(new Error(`Unsupported item type for delete: ${type}`));
      }
    } catch (error) {
      return Promise.reject(error);
    }
  });

  // Delete transient request files by their absolute paths
  // This is a simpler handler specifically for cleaning up transient requests
  // tempDirectory: the collection's temp directory path to validate files belong to this collection
  ipcMain.handle('renderer:delete-transient-requests', async (event, filePaths, tempDirectory) => {
    const brunoTempPrefix = getTransientCollectionPrefix();
    const results = { deleted: [], skipped: [], errors: [] };

    // Validate tempDirectory is within Bruno transient directory
    const normalizedTempDir = tempDirectory ? path.normalize(tempDirectory) : null;
    if (!normalizedTempDir || !normalizedTempDir.startsWith(brunoTempPrefix)) {
      return { deleted: [], skipped: filePaths.map((p) => ({ path: p, reason: 'Invalid temp directory' })), errors: [] };
    }

    for (const filePath of filePaths) {
      try {
        // Safety check: only delete files within the collection's temp directory
        const normalizedPath = path.normalize(filePath);
        if (!normalizedPath.startsWith(normalizedTempDir + path.sep) && normalizedPath !== normalizedTempDir) {
          results.skipped.push({ path: filePath, reason: 'Not in collection temp directory' });
          continue;
        }

        // Check if file exists before trying to delete
        if (!fs.existsSync(filePath)) {
          results.skipped.push({ path: filePath, reason: 'File does not exist' });
          continue;
        }

        // Delete the file and its UID mapping
        deleteRequestUid(filePath);
        fs.unlinkSync(filePath);
        results.deleted.push(filePath);
      } catch (error) {
        results.errors.push({ path: filePath, error: error.message });
      }
    }

    return results;
  });

  ipcMain.handle('renderer:open-multiple-collections', async (e, collectionPaths, options = {}) => {
    if (watcher && mainWindow) {
      const { openedCollections, ...result } = await openCollectionsByPathname(mainWindow, watcher, collectionPaths, options);
      if (options.recordRecent === true) {
        recordRecentCollectionsOpened(openedCollections);
        removeGoneRecentCollections([...result.invalid, ...result.failed.map((failure) => failure.path)]);
      }
      if (options.workspacePath) {
        const { setCollectionWorkspace } = require('../store/process-env');
        const { generateUidBasedOnHash } = require('../utils/common');
        for (const collectionPath of result?.opened || []) {
          const collectionUid = generateUidBasedOnHash(collectionPath);
          setCollectionWorkspace(collectionUid, options.workspacePath);
        }
      }

      return result;
    }

    return {
      opened: [],
      failed: [],
      invalid: []
    };
  });

  ipcMain.handle('renderer:set-collection-workspace', (event, collectionUid, workspacePath) => {
    if (workspacePath) {
      const { setCollectionWorkspace } = require('../store/process-env');
      setCollectionWorkspace(collectionUid, workspacePath);
    }
  });

  ipcMain.handle('renderer:remove-collection', async (event, collectionPath, collectionUid, workspacePath, collectionName) => {
    if (typeof collectionPath === 'string' && generateUidBasedOnHash(collectionPath) === collectionUid) {
      recordRecentCollectionRemoved(collectionPath, collectionName);
    }

    if (watcher && mainWindow) {
      watcher.removeWatcher(collectionPath, mainWindow, collectionUid);
    }

    await require('./mount').unmount(collectionUid).catch(() => {});

    // Clean up
    const { clearCollectionWorkspace } = require('../store/process-env');
    clearCollectionWorkspace(collectionUid);

    if (workspacePath && workspacePath !== 'default') {
      try {
        await removeCollectionFromWorkspace(workspacePath, collectionPath);
      } catch (error) {
        console.error('Error removing collection from workspace.yml:', error);
      }
    }

    try {
      if (!isCollectionInAnyOpenWorkspace(collectionPath)) {
        require('./mount').clearCollectionIndex(collectionPath);
      }
    } catch (error) {
      console.error('Error clearing the file cache for removed collection:', error);
    }

    // Clean up AppData spec files for this collection
    try {
      cleanupSpecFilesForCollection(collectionPath);
    } catch (error) {
      console.error('Error cleaning up spec files for removed collection:', error);
    }
  });

  ipcMain.handle('renderer:import-collection', async (_, collection, collectionLocation, options = {}) => {
    const format = options.format || DEFAULT_COLLECTION_FORMAT;
    const collections = Array.isArray(collection) ? collection : [collection];
    let completedImports = 0;
    let failedImports = 0;
    const successfulImports = [];
    const openedCollections = [];

    for (const coll of collections) {
      try {
        // Sending a "started" and "ended" event to renderer to start and stop the spinner.
        mainWindow.webContents.send('main:collection-import-started', coll.uid);

        let collectionName = sanitizeName(coll.name);
        let collectionPath = path.join(collectionLocation, collectionName);

        // Guard against an empty sanitized name that would resolve to collectionLocation itself.
        if (!collectionName || collectionName === '.' || collectionName === '..') {
          throw new Error(`Invalid collection name "${coll.name}": cannot derive a safe folder name`);
        }

        const resolvedCollectionPath = path.resolve(collectionPath);
        const resolvedCollectionLocation = path.resolve(collectionLocation);
        const relativeDest = path.relative(resolvedCollectionLocation, resolvedCollectionPath);

        // Require the destination to be a strict child of the collection location so an
        // overwrite can never delete the location directory itself or escape it.
        if (
          relativeDest === ''
          || relativeDest === '..'
          || relativeDest.startsWith(`..${path.sep}`)
          || path.isAbsolute(relativeDest)
        ) {
          throw new Error(`Invalid collection destination: "${collectionPath}" is not inside "${collectionLocation}"`);
        }

        const isExistingCollection = () => {
          return (
            fs.existsSync(path.join(collectionPath, 'bruno.json'))
            || fs.existsSync(path.join(collectionPath, 'opencollection.yml'))
          );
        };

        const getBrunoJsonConfig = (collection) => {
          const brunoConfig = collection.brunoConfig || {
            type: 'collection',
            ignore: ['node_modules', '.git']
          };
          // collection.name reflects the auto-rename on a folder collision; a supplied brunoConfig.name does not
          brunoConfig.name = collection.name;
          if (brunoConfig.proxy) {
            brunoConfig.proxy = transformProxyConfig(brunoConfig.proxy);
          }
          return brunoConfig;
        };

        const claimUniqueFilename = (filename, claimedFilenames) => {
          const { name, ext } = path.parse(filename);
          let uniqueFilename = filename;
          let counter = 1;
          while (claimedFilenames.has(uniqueFilename.toLowerCase())) {
            uniqueFilename = `${name} (${counter})${ext}`;
            counter++;
          }
          claimedFilenames.add(uniqueFilename.toLowerCase());
          return uniqueFilename;
        };

        // Recursive function to parse the collection items and create files/folders
        const parseCollectionItems = async (items = [], currentPath) => {
          const claimedNames = new Set();
          await Promise.all(items.map(async (item) => {
            if (['http-request', 'graphql-request', 'grpc-request', 'ws-request'].includes(item.type)) {
              const sanitizedFilename = claimUniqueFilename(sanitizeName(getFilenameWithFormat(item, format)), claimedNames);
              const content = await stringifyRequestViaWorker(item, { format });
              const filePath = path.join(currentPath, sanitizedFilename);
              safeWriteFileSync(filePath, content);
            }
            if (item.type === 'folder') {
              // A name like `...` sanitizes to '', which would join to currentPath and merge the folder into its parent
              const sanitizedFolderName = claimUniqueFilename(sanitizeName(item?.filename || item?.name) || 'Untitled Folder', claimedNames);
              const folderPath = path.join(currentPath, sanitizedFolderName);
              fs.mkdirSync(folderPath, { recursive: true });

              if (item?.root?.meta?.name) {
                const folderFilePath = path.join(folderPath, `folder.${format}`);
                item.root.meta.seq = item.seq;
                const folderContent = await stringifyFolder(item.root, { format });
                safeWriteFileSync(folderFilePath, folderContent);
              }

              if (item.items && item.items.length) {
                await parseCollectionItems(item.items, folderPath);
              }
            }
            // Handle items of type 'js'
            if (item.type === 'js') {
              const sanitizedFilename = sanitizeName(item?.filename || `${item.name}.js`);
              const filePath = path.join(currentPath, sanitizedFilename);
              safeWriteFileSync(filePath, item.fileContent);
            }
          }));
        };

        const parseEnvironments = async (environments = [], currentPath) => {
          const envDirPath = path.join(currentPath, 'environments');
          if (!fs.existsSync(envDirPath)) {
            fs.mkdirSync(envDirPath);
          }

          await Promise.all(environments.map(async (env) => {
            const content = await stringifyEnvironment(env, { format });
            const sanitizedEnvFilename = sanitizeName(`${env.name}.${format}`);
            const filePath = path.join(envDirPath, sanitizedEnvFilename);
            safeWriteFileSync(filePath, content);
          }));
        };

        let skipWrites = false;

        // Preserve format-specific config from the existing collection so it
        // survives the overwrite swap (e.g. opencollection marker for YAML imports).
        const existingFormatConfig = {};

        // Variables to store original collection config for overwrite recovery/preservation
        let originalBrunoConfig = null;
        let originalTransientDir = null;

        if (fs.existsSync(collectionPath)) {
          if (options.overwrite) {
            // Only permit overwrite when the destination is an existing Bruno collection.
            if (!isExistingCollection()) {
              throw new Error(`"${collectionName}" exists but is not a Bruno collection; refusing to overwrite`);
            }

            // Build the replacement in a temp sibling directory and atomically swap it in
            // only after every file write succeeds, so the original is never lost on failure.
            const tempDir = fs.mkdtempSync(path.join(collectionLocation, '.bruno-import-temp-'));

            let overwriteSucceeded = false;
            try {
              // Capture the existing format marker before the swap.
              try {
                const existingConfigPath = path.join(collectionPath, format === 'yml' ? 'opencollection.yml' : 'bruno.json');
                fs.readFileSync(existingConfigPath, 'utf8');
                if (format === 'yml') {
                  existingFormatConfig.opencollection = '1.0.0';
                }
              } catch (_) {
                // No existing config file; marker will be absent.
              }

              const claimUniqueFilename = (filename, claimedFilenames) => {
                const { name, ext } = path.parse(filename);
                let uniqueFilename = filename;
                let counter = 1;
                while (claimedFilenames.has(uniqueFilename.toLowerCase())) {
                  uniqueFilename = `${name} (${counter})${ext}`;
                  counter++;
                }
                claimedFilenames.add(uniqueFilename.toLowerCase());
                return uniqueFilename;
              };

              // Recursive function to parse the collection items and create files/folders
              const parseCollectionItems = async (items = [], currentPath) => {
                const requestFilenames = new Set();
                await Promise.all(items.map(async (item) => {
                  if (['http-request', 'graphql-request', 'grpc-request', 'ws-request'].includes(item.type)) {
                    const sanitizedFilename = claimUniqueFilename(sanitizeName(getFilenameWithFormat(item, format)), requestFilenames);
                    const content = await stringifyRequestViaWorker(item, { format });
                    const filePath = path.join(currentPath, sanitizedFilename);
                    safeWriteFileSync(filePath, content);
                  }
                  if (item.type === 'folder') {
                    const sanitizedFolderName = sanitizeName(item?.filename || item?.name);
                    const folderPath = path.join(currentPath, sanitizedFolderName);
                    fs.mkdirSync(folderPath, { recursive: true });

                    if (item?.root?.meta?.name) {
                      const folderFilePath = path.join(folderPath, `folder.${format}`);
                      item.root.meta.seq = item.seq;
                      const folderContent = await stringifyFolder(item.root, { format });
                      safeWriteFileSync(folderFilePath, folderContent);
                    }

                    if (item.items && item.items.length) {
                      await parseCollectionItems(item.items, folderPath);
                    }
                  }
                  // Handle items of type 'js'
                  if (item.type === 'js') {
                    const sanitizedFilename = sanitizeName(item?.filename || `${item.name}.js`);
                    const filePath = path.join(currentPath, sanitizedFilename);
                    safeWriteFileSync(filePath, item.fileContent);
                  }
                }));
              };

              const parseEnvironments = async (environments = [], currentPath) => {
                const envDirPath = path.join(currentPath, 'environments');
                fs.mkdirSync(envDirPath, { recursive: true });

                await Promise.all(environments.map(async (env) => {
                  const content = await stringifyEnvironment(env, { format });
                  const sanitizedEnvFilename = sanitizeName(`${env.name}.${format}`);
                  const filePath = path.join(envDirPath, sanitizedEnvFilename);
                  safeWriteFileSync(filePath, content);
                }));
              };

              const brunoConfig = {
                ...getBrunoJsonConfig(coll),
                name: coll.name // preserve original display name, not sanitized folder name
              };

              // Convert absolute local file paths to collection-relative (git-shareable)
              if (Array.isArray(brunoConfig.openapi)) {
                for (const entry of brunoConfig.openapi) {
                  if (entry.sourceUrl && path.isAbsolute(entry.sourceUrl)) {
                    entry.sourceUrl = path.relative(tempDir, entry.sourceUrl);
                  }
                }
              }

              if (format === 'yml') {
                brunoConfig.opencollection = '1.0.0';
                const collectionContent = await stringifyCollection(coll.root, brunoConfig, { format });
                fs.writeFileSync(path.join(tempDir, 'opencollection.yml'), collectionContent);
              } else if (format === 'bru') {
                const bruJsonConfig = { ...brunoConfig, version: '1' };
                if (brunoConfig.version) {
                  bruJsonConfig.collectionVersion = brunoConfig.version;
                }
                const stringifiedBrunoConfig = await stringifyJson(bruJsonConfig);
                fs.writeFileSync(path.join(tempDir, 'bruno.json'), stringifiedBrunoConfig);

                const collectionContent = await stringifyCollection(coll.root, brunoConfig, { format });
                fs.writeFileSync(path.join(tempDir, 'collection.bru'), collectionContent);
              } else {
                throw new Error(`Invalid format: ${format}`);
              }

              await parseCollectionItems(coll.items, tempDir);
              await parseEnvironments(coll.environments, tempDir);

              const { size, filesCount } = await getCollectionStats(tempDir);
              brunoConfig.size = size;
              brunoConfig.filesCount = filesCount;

              // Atomic swap: keep the original until the replacement is fully in place.
              // Rename the original to a backup location first, then move the staged
              // copy into its place. If the move fails, restore the backup so nothing
              // is lost.
              const backupDir = path.join(collectionLocation, `.bruno-import-backup-${crypto.randomUUID()}`);

              // Helper to read brunoConfig from an existing collection on disk
              const readExistingCollectionConfig = (collPath, fmt) => {
                try {
                  const configPath = path.join(collPath, fmt === 'yml' ? 'opencollection.yml' : 'bruno.json');
                  const content = fs.readFileSync(configPath, 'utf8');
                  if (fmt === 'yml') {
                    const yaml = require('js-yaml');
                    return yaml.load(content);
                  }
                  return JSON.parse(content);
                } catch (_) {
                  return null;
                }
              };

              // Capture the original collection's brunoConfig (proxy, ignore, scripting, etc.)
              // and transient directory path BEFORE the swap, so we can restore them on failure.
              // Prefer the mounted config from the mount manager (has runtime state), fallback to disk.
              const oldUid = generateUidBasedOnHash(collectionPath);
              let mountedEntry = null;
              if (watcher && mainWindow) {
                mountedEntry = require('./mount').getMountedCollection(oldUid);
                if (mountedEntry) {
                  originalBrunoConfig = mountedEntry.brunoConfig;
                  originalTransientDir = mountedEntry.tempDirectoryPath;
                } else {
                  // Read the existing collection's config from disk
                  originalBrunoConfig = readExistingCollectionConfig(collectionPath, format);
                  // Fallback to imported collection's config if reading fails
                  if (!originalBrunoConfig) {
                    originalBrunoConfig = getBrunoJsonConfig(coll);
                  }
                  // Get transient directory path if it exists
                  originalTransientDir = watcher.tempDirectoryMap?.[collectionPath] || null;
                }
              }

              // Enumerate user-owned dotfiles from the existing collection BEFORE the
              // original is renamed away, so enumeration failure leaves the original at
              // its path. Copy dotfiles into the staging dir before the rename, so a copy
              // failure cannot leave the original overwritten without its dotfiles.
              const dotFileEntries = [];
              for (const entry of fs.readdirSync(collectionPath)) {
                if (entry.startsWith('.')) {
                  dotFileEntries.push(entry);
                }
              }

              for (const entry of dotFileEntries) {
                const src = path.join(collectionPath, entry);
                const dest = path.join(tempDir, entry);
                if (fs.lstatSync(src).isDirectory()) {
                  fs.cpSync(src, dest, { recursive: true, verbatimSymlinks: true });
                } else {
                  fs.cpSync(src, dest, { verbatimSymlinks: true });
                }
              }

              // Release watcher/mount before renaming the collection root. On Windows,
              // an active watcher on a descendant can block renaming its ancestor.
              if (watcher && mainWindow) {
                await watcher.removeWatcher(collectionPath, mainWindow, oldUid);
                await require('./mount').unmount(oldUid).catch(() => {});
              }

              let swapSucceeded = false;
              try {
                fs.renameSync(collectionPath, backupDir);
                try {
                  fs.renameSync(tempDir, collectionPath);
                  swapSucceeded = true;
                  overwriteSucceeded = true;
                  skipWrites = true;

                  // On successful swap: start watching the replacement.
                  // Use the ORIGINAL collection's brunoConfig (proxy, ignore, scripting, etc.)
                  // so that the collection's settings are preserved, while the content is updated.
                  if (watcher && mainWindow) {
                    const configToUse = originalBrunoConfig || brunoConfig;
                    watcher.addWatcher(mainWindow, collectionPath, oldUid, configToUse, false);
                    // Restore transient directory watcher if it existed
                    if (originalTransientDir) {
                      watcher.addTempDirectoryWatcher(mainWindow, collectionPath, originalTransientDir, oldUid, configToUse);
                    }
                  }
                } finally {
                  if (!swapSucceeded) {
                    // Restore the original collection if the move failed.
                    try { fs.renameSync(backupDir, collectionPath); } catch (_) {}
                  } else {
                    // Remove the backup now that the swap is complete.
                    try { fs.rmSync(backupDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch (_) {}
                  }
                }
              } finally {
                // If the swap failed, restore watcher/mount/transient on the original path so
                // the still-open collection remains usable with its original config.
                if (!swapSucceeded && watcher && mainWindow && fs.existsSync(collectionPath)) {
                  try {
                    const configToUse = originalBrunoConfig || brunoConfig;
                    watcher.addWatcher(mainWindow, collectionPath, oldUid, configToUse, false);
                    // Restore transient directory watcher if it existed
                    if (originalTransientDir) {
                      watcher.addTempDirectoryWatcher(mainWindow, collectionPath, originalTransientDir, oldUid, configToUse);
                    }
                    // Re-mount the collection with original config
                    await openCollection(mainWindow, watcher, collectionPath).catch(() => {});
                  } catch (_) {}
                }
              }
            } finally {
              if (!overwriteSucceeded) {
                try { fs.rmSync(tempDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch (_) {}
              }
            }
          } else {
            // Auto-rename to a unique folder name (default behaviour).
            const uniqueName = await findUniqueFolderName(coll.name, collectionLocation);
            collectionName = sanitizeName(uniqueName);
            collectionPath = path.join(collectionLocation, collectionName);
            coll.name = uniqueName;
          }
        }

        let uid = null;
        let brunoConfig = null;

        if (skipWrites) {
          // Overwrite swap was completed above. All files were written to the temp
          // directory and atomically swapped into place. Rebuild config/uid for the
          // final path and complete sync steps against collectionPath.
          uid = generateUidBasedOnHash(collectionPath);
          // Use the ORIGINAL collection's brunoConfig (proxy, ignore, scripting, etc.)
          // so that the collection's settings are preserved, while the content is updated.
          brunoConfig = originalBrunoConfig || getBrunoJsonConfig(coll);

          // Restore format-specific markers from the existing collection (e.g. opencollection
          // for YAML imports) that getBrunoJsonConfig does not set.
          Object.assign(brunoConfig, existingFormatConfig);

          // Rebase openapi sourceUrl values from tempDir-relative to collectionPath-relative.
          if (Array.isArray(brunoConfig.openapi)) {
            for (const entry of brunoConfig.openapi) {
              if (entry.sourceUrl && path.isAbsolute(entry.sourceUrl)) {
                entry.sourceUrl = path.relative(collectionPath, entry.sourceUrl);
              }
            }
          }

          // Clean up any sync records staged under tempDir (no longer exists after rename),
          // then record against the final collection path.
          const rawOpenAPISpec = options.rawOpenAPISpecs?.[coll.uid];
          if (rawOpenAPISpec && brunoConfig.openapi?.length) {
            const specContent = typeof rawOpenAPISpec === 'string'
              ? rawOpenAPISpec
              : JSON.stringify(rawOpenAPISpec, null, 2);
            const syncMetadata = await saveSpecAndUpdateMetadata({ collectionPath, specContent });
            brunoConfig.openapi[0] = { ...brunoConfig.openapi[0], ...syncMetadata };
            approveOpenApiSyncSource({ collectionPath });
          }

          const { size, filesCount } = await getCollectionStats(collectionPath);
          brunoConfig.size = size;
          brunoConfig.filesCount = filesCount;
        } else {
          // createDirectory throws if the directory already exists; when overwriting we
          // write into the existing collection folder, so only create it when missing.
          if (!fs.existsSync(collectionPath)) {
            await createDirectory(collectionPath);
          }

          uid = generateUidBasedOnHash(collectionPath);
          brunoConfig = getBrunoJsonConfig(coll);

          // Convert absolute local file paths to collection-relative (git-shareable)
          if (Array.isArray(brunoConfig.openapi)) {
            for (const entry of brunoConfig.openapi) {
              if (entry.sourceUrl && path.isAbsolute(entry.sourceUrl)) {
                entry.sourceUrl = path.relative(collectionPath, entry.sourceUrl);
              }
            }
          }

          if (format === 'yml') {
            brunoConfig.opencollection = '1.0.0';
            const collectionContent = await stringifyCollection(coll.root, brunoConfig, { format });
            await writeFile(path.join(collectionPath, 'opencollection.yml'), collectionContent);
          } else if (format === 'bru') {
            const bruJsonConfig = { ...brunoConfig, version: '1' };
            if (brunoConfig.version) {
              bruJsonConfig.collectionVersion = brunoConfig.version;
            }
            const stringifiedBrunoConfig = await stringifyJson(bruJsonConfig);
            await writeFile(path.join(collectionPath, 'bruno.json'), stringifiedBrunoConfig);

            const collectionContent = await stringifyCollection(coll.root, brunoConfig, { format });
            await writeFile(path.join(collectionPath, 'collection.bru'), collectionContent);
          } else {
            throw new Error(`Invalid format: ${format}`);
          }

          // create folder and files based on collection
          await parseCollectionItems(coll.items, collectionPath);
          await parseEnvironments(coll.environments, collectionPath);

          // Save OpenAPI spec file for sync support
          const rawOpenAPISpec = options.rawOpenAPISpecs?.[coll.uid];
          if (rawOpenAPISpec && brunoConfig.openapi?.length) {
            const specContent = typeof rawOpenAPISpec === 'string'
              ? rawOpenAPISpec
              : JSON.stringify(rawOpenAPISpec, null, 2);
            const syncMetadata = await saveSpecAndUpdateMetadata({ collectionPath, specContent });
            brunoConfig.openapi[0] = { ...brunoConfig.openapi[0], ...syncMetadata };
            // Importing from a spec is the user choosing this source.
            approveOpenApiSyncSource({ collectionPath });
          }

          const { size, filesCount } = await getCollectionStats(collectionPath);
          brunoConfig.size = size;
          brunoConfig.filesCount = filesCount;
        }

        // Notify the renderer to remove this collection from the Redux store so that
        // main:collection-opened can re-mount it with the new content (fixes stale
        // sidebar entries when switching formats, e.g. BRU → YAML). Only sent when
        // an existing collection was overwritten (skipWrites === true).
        if (skipWrites) {
          mainWindow.webContents.send('main:remove-collection-from-store', uid);
          ipcMain.emit('main:remove-collection-from-store', mainWindow, uid);
        }

        mainWindow.webContents.send('main:collection-opened', collectionPath, uid, brunoConfig);
        ipcMain.emit('main:collection-opened', mainWindow, collectionPath, uid, brunoConfig);

        mainWindow.webContents.send('main:collection-import-ended', coll.uid);

        successfulImports.push({
          path: collectionPath,
          name: coll.name
        });
        openedCollections.push({ path: collectionPath, name: brunoConfig.name });
        // Increment completed imports
        completedImports++;
      } catch (error) {
        mainWindow.webContents.send('main:collection-import-failed', coll.uid, {
          message: `Error ${error.message}`
        });
        console.error(`Failed to import collection: ${coll.name}, Error: ${error.message}`);

        // Increment failed imports
        failedImports++;

        // Continue with next collection instead of breaking
        continue;
      }
    }

    recordRecentCollectionsOpened(openedCollections);

    // Send final status when all collections have been processed (either succeeded or failed)
    if ((completedImports + failedImports) === collections.length) {
      mainWindow.webContents.send('main:all-collections-import-ended', {
        message: `Import completed. ${completedImports} collections imported successfully, ${failedImports} failed.`,
        status: {
          total: collections.length,
          succeeded: completedImports,
          failed: failedImports
        }
      });
    }

    return {
      success: {
        count: completedImports,
        items: successfulImports
      }
    };
  });

  ipcMain.handle('renderer:clone-folder', async (event, itemFolder, collectionPath, collectionPathname) => {
    try {
      validatePathIsInsideCollection(collectionPath);

      const format = getCollectionFormat(collectionPathname);

      // Recursive function to parse the folder and create files/folders.
      const parseCollectionItems = async (items = [], currentPath) => {
        for (const item of items) {
          if (['http-request', 'graphql-request', 'grpc-request'].includes(item.type)) {
            const content = await stringifyRequestViaWorker(item, { format });

            // Use the correct file extension based on target format
            const baseName = path.parse(item.filename).name;

            if (!validateName(baseName)) {
              throw new Error(`${baseName} is not a valid filename`);
            }

            const newFilename = format === 'yml' ? `${baseName}.yml` : `${baseName}.bru`;
            const filePath = path.join(currentPath, newFilename);

            validatePathIsInsideCollection(filePath);
            safeWriteFileSync(filePath, content);
          }
          if (item.type === 'folder') {
            const folderName = path.basename(item.filename);

            if (!validateName(folderName)) {
              throw new Error(`${folderName} is not a valid folder name`);
            }

            const folderPath = path.join(currentPath, folderName);
            validatePathIsInsideCollection(folderPath);
            fs.mkdirSync(folderPath);

            // If folder has a root element, then I should write its folder file
            if (item.root) {
              const folderContent = await stringifyFolder(item.root, { format });
              folderContent.name = item.name;
              if (folderContent) {
                const folderFilePath = path.join(folderPath, `folder.${format}`);
                safeWriteFileSync(folderFilePath, folderContent);
              }
            }

            if (item.items && item.items.length) {
              await parseCollectionItems(item.items, folderPath);
            }
          }
        }
      };

      // Resolve the top-level folder name atomically; collisions get a numeric
      // suffix instead of throwing. Children go into the freshly-created dir.
      const { pathname: resolvedPath } = await mkdirUnique(path.dirname(collectionPath), path.basename(collectionPath));

      // If initial folder has a root element, then I should write its folder file
      if (itemFolder.root) {
        const folderContent = await stringifyFolder(itemFolder.root, { format });
        if (folderContent) {
          const folderFilePath = path.join(resolvedPath, `folder.${format}`);
          safeWriteFileSync(folderFilePath, folderContent);
        }
      }

      // create folder and files based on another folder
      await parseCollectionItems(itemFolder.items, resolvedPath);

      return { pathname: resolvedPath, filename: path.basename(resolvedPath) };
    } catch (error) {
      return Promise.reject(error);
    }
  });

  ipcMain.handle('renderer:resequence-items', async (event, itemsToResequence, collectionPathname) => {
    try {
      const format = getCollectionFormat(collectionPathname);

      for (const item of itemsToResequence) {
        validatePathIsInsideCollection(item.pathname);

        if (item?.type === 'folder') {
          if (!fs.existsSync(item.pathname)) {
            continue;
          }
          const folderRootPath = path.join(item.pathname, `folder.${format}`);
          let folderJsonData = {
            meta: {
              name: path.basename(item.pathname),
              seq: item.seq
            }
          };
          if (fs.existsSync(folderRootPath)) {
            const folderContent = fs.readFileSync(folderRootPath, 'utf8');
            folderJsonData = await parseFolder(folderContent, { format });
            if (!folderJsonData?.meta) {
              folderJsonData.meta = {
                name: path.basename(item.pathname),
                seq: item.seq
              };
            }
            if (folderJsonData?.meta?.seq === item.seq) {
              continue;
            }
            folderJsonData.meta.seq = item.seq;
          }
          const content = await stringifyFolder(folderJsonData, { format });
          await writeFile(folderRootPath, content);
        } else if (REQUEST_TYPES.includes(item?.type)) {
          if (fs.existsSync(item.pathname)) {
            const itemToSave = transformRequestToSaveToFilesystem(item);
            const content = await stringifyRequestViaWorker(itemToSave, { format });
            await writeFile(item.pathname, content);
          }
        } else if (item?.type === 'app') {
          if (fs.existsSync(item.pathname)) {
            const existingContent = fs.readFileSync(item.pathname, 'utf8');
            const appJson = parseRequest(existingContent, { format });
            if (appJson?.seq === item.seq) {
              continue;
            }
            appJson.seq = item.seq;
            const newContent = stringifyRequest(appJson, { format });
            await writeFile(item.pathname, newContent);
          }
        }
      }
      return true;
    } catch (error) {
      console.error('Error in resequence-items:', error);
      return Promise.reject(error);
    }
  });

  ipcMain.handle('renderer:move-file-item', async (event, itemPath, destinationPath) => {
    try {
      validatePathIsInsideCollection(itemPath);
      validatePathIsInsideCollection(destinationPath);

      const itemContent = fs.readFileSync(itemPath, 'utf8');
      const newItemPath = path.join(destinationPath, path.basename(itemPath));

      moveRequestUid(itemPath, newItemPath);

      fs.unlinkSync(itemPath);
      safeWriteFileSync(newItemPath, itemContent);
    } catch (error) {
      return Promise.reject(error);
    }
  });

  ipcMain.handle('renderer:move-item', async (event, { targetDirname, sourcePathname }) => {
    validatePathIsInsideCollection(sourcePathname);
    validatePathIsInsideCollection(targetDirname);

    // Serialize per destination dir: move is copy-then-delete (multi-step).
    return withDirLock(targetDirname, async () => {
      try {
        if (!fs.existsSync(targetDirname)) {
          throw new Error(`Target directory: ${targetDirname} does not exist`);
        }

        // No-op if the item is already in the destination directory (e.g. a
        // same-folder drop).
        if (canonicalPath(path.dirname(sourcePathname)) === canonicalPath(targetDirname)) {
          return { newPathname: sourcePathname };
        }

        // Resolve a collision-free target; silently suffix instead of throwing.
        const targetPathname = getUniqueTargetPath(sourcePathname, targetDirname);

        const pathnamesBefore = await getPaths(sourcePathname);
        // Remap by the source→target prefix so the (possibly suffixed) basename
        // is reflected in every nested path.
        const pathnamesAfter = pathnamesBefore?.map((p) => p?.replace(sourcePathname, targetPathname));

        // move the request uids of the previous file/folders to the new file/folder items
        pathnamesAfter?.forEach((_, index) => {
          moveRequestUid(pathnamesBefore[index], pathnamesAfter[index]);
        });

        try {
          await copyPathTo(sourcePathname, targetPathname);
          await removePath(sourcePathname);
        } catch (error) {
          pathnamesAfter?.forEach((_, index) => {
            moveRequestUid(pathnamesAfter[index], pathnamesBefore[index]);
          });
          throw error;
        }

        return { newPathname: targetPathname };
      } catch (error) {
        return Promise.reject(error);
      }
    });
  });

  ipcMain.handle('renderer:move-item-cross-format', async (event, { targetDirname, sourcePathname, sourceFormat, targetFormat }) => {
    validatePathIsInsideCollection(sourcePathname);
    validatePathIsInsideCollection(targetDirname);

    // Serialize per destination dir: this is a write-then-delete (multi-step).
    return withDirLock(targetDirname, async () => {
      try {
        if (!fs.existsSync(sourcePathname)) {
          throw new Error('The item you are moving no longer exists.');
        }
        if (!fs.existsSync(targetDirname)) {
          throw new Error('The destination folder no longer exists.');
        }

        const sourceBasename = path.basename(sourcePathname);
        const filenameWithoutExt = sourceBasename.replace(/\.(bru|yml|yaml)$/, '');
        const targetExt = targetFormat === 'yml' ? 'yml' : 'bru';

        const sourceContent = await fs.promises.readFile(sourcePathname, 'utf8');
        const parsedRequest = parseRequest(sourceContent, { format: sourceFormat });
        const finalContent = stringifyRequest(parsedRequest, { format: targetFormat });

        // Resolve collisions silently with a numeric suffix instead of erroring.
        const desiredTargetPathname = path.join(targetDirname, `${filenameWithoutExt}.${targetExt}`);
        const targetPathname = getUniqueRenamePath(sourcePathname, desiredTargetPathname);

        moveRequestUid(sourcePathname, targetPathname);

        try {
          await fs.promises.writeFile(targetPathname, finalContent, { flag: 'wx' });
          await removePath(sourcePathname);
        } catch (error) {
          moveRequestUid(targetPathname, sourcePathname);
          throw error;
        }

        return { newPathname: targetPathname };
      } catch (error) {
        return Promise.reject(error);
      }
    });
  });

  ipcMain.handle('renderer:move-folder-item', async (event, folderPath, destinationPath) => {
    try {
      validatePathIsInsideCollection(folderPath);
      validatePathIsInsideCollection(destinationPath);

      const folderName = path.basename(folderPath);
      const newFolderPath = path.join(destinationPath, folderName);

      if (!fs.existsSync(folderPath)) {
        throw new Error(`folder: ${folderPath} does not exist`);
      }

      if (fs.existsSync(newFolderPath)) {
        throw new Error(`folder: ${newFolderPath} already exists`);
      }

      const requestFilesAtSource = await searchForRequestFiles(folderPath);

      for (const requestFile of requestFilesAtSource) {
        const newRequestFilePath = requestFile.replace(folderPath, newFolderPath);
        moveRequestUid(requestFile, newRequestFilePath);
      }

      fs.renameSync(folderPath, newFolderPath);
    } catch (error) {
      return Promise.reject(error);
    }
  });

  const writeBrunoConfig = async (brunoConfig, collectionPath, collectionRoot) => {
    const transformedBrunoConfig = transformBrunoConfigBeforeSave(_.cloneDeep(brunoConfig));
    const format = getCollectionFormat(collectionPath);

    if (format === 'bru') {
      const brunoConfigPath = path.join(collectionPath, 'bruno.json');
      const content = await stringifyJson(transformedBrunoConfig);
      await writeFile(brunoConfigPath, content);
    } else if (format === 'yml') {
      // opencollection.yml holds both config AND the collection root. If the caller
      // didn't supply a root (e.g. a config-only update before the tree finished
      // loading), recover it from disk so request defaults/docs/scripts aren't wiped.
      let rootToWrite = collectionRoot;
      if (!rootToWrite) {
        const ocYmlPath = path.join(collectionPath, 'opencollection.yml');
        if (fs.existsSync(ocYmlPath)) {
          const existing = fs.readFileSync(ocYmlPath, 'utf8');
          rootToWrite = parseCollection(existing, { format }).collectionRoot;
        }
      }
      const content = await stringifyCollection(rootToWrite, transformedBrunoConfig, { format });
      await writeFile(path.join(collectionPath, 'opencollection.yml'), content);
    } else {
      throw new Error(`Invalid collection format: ${format}`);
    }
  };

  ipcMain.handle('renderer:update-bruno-config', async (event, brunoConfig, collectionPath, collectionRoot) => {
    try {
      await writeBrunoConfig(brunoConfig, collectionPath, collectionRoot);
    } catch (error) {
      return Promise.reject(error);
    }
  });

  ipcMain.handle('renderer:ignore-folder', async (event, collectionUid, collectionPath, collectionRoot, brunoConfig, folderPath) => {
    try {
      const relativePath = path.relative(collectionPath, folderPath).replace(/\\/g, '/');
      const existingIgnores = brunoConfig?.ignore || [];
      const updatedBrunoConfig = {
        ...brunoConfig,
        ignore: [...new Set([...existingIgnores, relativePath])]
      };

      await writeBrunoConfig(updatedBrunoConfig, collectionPath, collectionRoot);
      setBrunoConfig(collectionUid, updatedBrunoConfig);
      collectionWatcher.unlinkItemPathInWatcher(folderPath);

      return updatedBrunoConfig;
    } catch (error) {
      return Promise.reject(error);
    }
  });

  ipcMain.handle('renderer:open-devtools', async () => {
    mainWindow.webContents.openDevTools();
  });

  ipcMain.handle('renderer:load-gql-schema-file', async () => {
    try {
      const { filePaths } = await dialog.showOpenDialog(mainWindow, {
        properties: ['openFile']
      });
      if (filePaths.length === 0) {
        return;
      }

      const jsonData = fs.readFileSync(filePaths[0], 'utf8');
      return safeParseJSON(jsonData);
    } catch (err) {
      return Promise.reject(new Error('Failed to load GraphQL schema file'));
    }
  });

  const updateCookiesAndNotify = async () => {
    const domainsWithCookies = await getDomainsWithCookies();
    mainWindow.webContents.send(
      'main:cookies-update',
      safeParseJSON(safeStringifyJSON(domainsWithCookies))
    );
    cookiesStore.saveCookieJar();
  };

  // Delete all cookies for a domain
  ipcMain.handle('renderer:delete-cookies-for-domain', async (event, domain) => {
    try {
      await deleteCookiesForDomain(domain);
      await updateCookiesAndNotify();
    } catch (error) {
      return Promise.reject(error);
    }
  });

  ipcMain.handle('renderer:delete-cookie', async (event, domain, path, cookieKey) => {
    try {
      await deleteCookie(domain, path, cookieKey);
      await updateCookiesAndNotify();
    } catch (error) {
      return Promise.reject(error);
    }
  });

  ipcMain.handle('renderer:convert-to-json', async (event, item, content, format = 'bru') => {
    try {
      const jsonContent = await parseRequestViaWorker(content, { format });
      const json = hydrateRequestWithUuid(jsonContent, item?.pathname);
      return json;
    } catch (error) {
      return Promise.reject(error);
    }
  });

  // add cookie
  ipcMain.handle('renderer:add-cookie', async (event, domain, cookie) => {
    try {
      await addCookieForDomain(domain, cookie);
      await updateCookiesAndNotify();
    } catch (error) {
      return Promise.reject(error);
    }
  });

  // modify cookie
  ipcMain.handle('renderer:modify-cookie', async (event, domain, oldCookie, cookie) => {
    try {
      await modifyCookieForDomain(domain, oldCookie, cookie);
      await updateCookiesAndNotify();
    } catch (error) {
      return Promise.reject(error);
    }
  });

  ipcMain.handle('renderer:get-parsed-cookie', async (event, cookieStr) => {
    try {
      return parseCookieString(cookieStr);
    } catch (error) {
      return Promise.reject(error);
    }
  });

  ipcMain.handle('renderer:create-cookie-string', async (event, cookie) => {
    try {
      return createCookieString(cookie);
    } catch (error) {
      return Promise.reject(error);
    }
  });

  ipcMain.handle('renderer:save-collection-security-config', async (event, collectionPath, securityConfig) => {
    try {
      collectionSecurityStore.setSecurityConfigForCollection(collectionPath, {
        jsSandboxMode: securityConfig.jsSandboxMode
      });
    } catch (error) {
      return Promise.reject(error);
    }
  });

  ipcMain.handle('renderer:get-collection-security-config', async (event, collectionPath) => {
    try {
      return collectionSecurityStore.getSecurityConfigForCollection(collectionPath);
    } catch (error) {
      return Promise.reject(error);
    }
  });

  ipcMain.handle('renderer:update-ui-state-snapshot', async (event, { type, data }) => {
    try {
      await snapshotManager.update({ type, data });
    } catch (error) {
      throw new Error(error.message);
    }
  });

  ipcMain.handle('renderer:fetch-oauth2-credentials', async (event, { itemUid, request, collection }) => {
    try {
      if (request.oauth2) {
        const requestCopy = _.cloneDeep(request);
        const { uid: collectionUid, pathname: collectionPath, runtimeVariables, environments = [], activeEnvironmentUid } = collection;
        const environment = resolveEnvironmentInheritance({
          environments,
          targetEnvironment: _.find(environments, (e) => e.uid === activeEnvironmentUid)
        });
        const envVars = getEnvVars(environment);
        const processEnvVars = getProcessEnvVars(collectionUid);
        const partialItem = { uid: itemUid };
        const requestTreePath = getTreePathFromCollectionToItem(collection, partialItem);
        mergeVars(collection, requestCopy, requestTreePath);
        const globalEnvironmentVariables = collection.globalEnvironmentVariables;
        const promptVariables = collection.promptVariables;
        interpolateVars(requestCopy, envVars, runtimeVariables, processEnvVars);
        const { oauth2: { grantType, accessTokenUrl, refreshTokenUrl }, collectionVariables, folderVariables, requestVariables } = requestCopy || {};

        // For OAuth2 token requests, use accessTokenUrl for cert/proxy config instead of main request URL
        let certsAndProxyConfigForTokenUrl = null;
        let certsAndProxyConfigForRefreshUrl = null;

        if (accessTokenUrl && grantType !== 'implicit') {
          const interpolatedTokenUrl = interpolateString(accessTokenUrl, {
            globalEnvironmentVariables,
            collectionVariables,
            envVars,
            folderVariables,
            requestVariables,
            runtimeVariables,
            processEnvVars,
            promptVariables
          });
          const tokenRequestForConfig = { ...requestCopy, url: interpolatedTokenUrl };
          certsAndProxyConfigForTokenUrl = await getCertsAndProxyConfig({
            collectionUid,
            collection,
            request: tokenRequestForConfig,
            envVars,
            runtimeVariables,
            processEnvVars,
            collectionPath,
            globalEnvironmentVariables
          });
        }

        // For refresh token requests, use refreshTokenUrl if available, otherwise accessTokenUrl
        const tokenUrlForRefresh = refreshTokenUrl || accessTokenUrl;
        if (tokenUrlForRefresh && grantType !== 'implicit') {
          const interpolatedRefreshUrl = interpolateString(tokenUrlForRefresh, {
            globalEnvironmentVariables,
            collectionVariables,
            envVars,
            folderVariables,
            requestVariables,
            runtimeVariables,
            processEnvVars,
            promptVariables
          });
          const refreshRequestForConfig = { ...requestCopy, url: interpolatedRefreshUrl };
          certsAndProxyConfigForRefreshUrl = await getCertsAndProxyConfig({
            collectionUid,
            collection,
            request: refreshRequestForConfig,
            envVars,
            runtimeVariables,
            processEnvVars,
            collectionPath,
            globalEnvironmentVariables
          });
        }

        switch (grantType) {
          case 'authorization_code':
            interpolateVars(requestCopy, envVars, runtimeVariables, processEnvVars);
            return await getOAuth2TokenUsingAuthorizationCode({
              request: requestCopy,
              collectionUid,
              forceFetch: true,
              certsAndProxyConfigForTokenUrl,
              certsAndProxyConfigForRefreshUrl
            });

          case 'client_credentials':
            interpolateVars(requestCopy, envVars, runtimeVariables, processEnvVars);
            return await getOAuth2TokenUsingClientCredentials({
              request: requestCopy,
              collectionUid,
              forceFetch: true,
              certsAndProxyConfigForTokenUrl,
              certsAndProxyConfigForRefreshUrl
            });

          case 'password':
            interpolateVars(requestCopy, envVars, runtimeVariables, processEnvVars);
            return await getOAuth2TokenUsingPasswordCredentials({
              request: requestCopy,
              collectionUid,
              forceFetch: true,
              certsAndProxyConfigForTokenUrl,
              certsAndProxyConfigForRefreshUrl
            });

          case 'implicit':
            interpolateVars(requestCopy, envVars, runtimeVariables, processEnvVars);
            return await getOAuth2TokenUsingImplicitGrant({
              request: requestCopy,
              collectionUid,
              forceFetch: true
            });

          default:
            return {
              error: `Unsupported grant type: ${grantType}`,
              credentials: null,
              url: null,
              collectionUid,
              credentialsId: null
            };
        }
      }
    } catch (error) {
      return { error: error.message, debugInfo: error.debugInfo };
    }
  });

  ipcMain.handle('renderer:refresh-oauth2-credentials', async (event, { itemUid, request, collection }) => {
    try {
      if (request.oauth2) {
        const requestCopy = _.cloneDeep(request);
        const { uid: collectionUid, pathname: collectionPath, runtimeVariables, environments = [], activeEnvironmentUid } = collection;
        const environment = resolveEnvironmentInheritance({
          environments,
          targetEnvironment: _.find(environments, (e) => e.uid === activeEnvironmentUid)
        });
        const envVars = getEnvVars(environment);
        const processEnvVars = getProcessEnvVars(collectionUid);
        const partialItem = { uid: itemUid };
        const requestTreePath = getTreePathFromCollectionToItem(collection, partialItem);
        mergeVars(collection, requestCopy, requestTreePath);
        interpolateVars(requestCopy, envVars, runtimeVariables, processEnvVars);
        const globalEnvironmentVariables = collection.globalEnvironmentVariables;

        const certsAndProxyConfig = await getCertsAndProxyConfig({
          collectionUid,
          collection,
          request: requestCopy,
          envVars,
          runtimeVariables,
          processEnvVars,
          collectionPath,
          globalEnvironmentVariables
        });

        const { credentials, url, credentialsId, debugInfo } = await refreshOauth2Token({ requestCopy, collectionUid, certsAndProxyConfig });
        return { credentials, url, collectionUid, credentialsId, debugInfo };
      }
    } catch (error) {
      return Promise.reject(error);
    }
  });

  ipcMain.handle('renderer:cancel-oauth2-authorization-request', async () => {
    try {
      const cancelled = cancelOAuth2AuthorizationRequest();
      return { success: true, cancelled };
    } catch (err) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('renderer:is-oauth2-authorization-request-in-progress', () => {
    return isOauth2AuthorizationRequestInProgress();
  });

  // todo: could be removed
  ipcMain.handle('renderer:load-request-via-worker', async (event, { collectionUid, pathname }) => {
    let fileStats;
    try {
      fileStats = fs.statSync(pathname);
      if (hasBruExtension(pathname)) {
        const file = {
          meta: {
            collectionUid,
            pathname,
            name: path.basename(pathname)
          }
        };
        const bruContent = fs.readFileSync(pathname, 'utf8');
        const metaJson = parseBruFileMeta(bruContent);
        file.data = metaJson;
        file.loading = true;
        file.partial = true;
        file.size = sizeInMB(fileStats?.size);
        hydrateRequestWithUuid(file.data, pathname);
        mainWindow.webContents.send('main:collection-tree-updated', 'addFile', file);
        file.data = await parseRequestViaWorker(bruContent, { format: 'bru' });
        file.partial = false;
        file.loading = true;
        file.size = sizeInMB(fileStats?.size);
        hydrateRequestWithUuid(file.data, pathname);
        mainWindow.webContents.send('main:collection-tree-updated', 'addFile', file);
      }
    } catch (error) {
      if (hasBruExtension(pathname)) {
        const file = {
          meta: {
            collectionUid,
            pathname,
            name: path.basename(pathname)
          }
        };
        const bruContent = fs.readFileSync(pathname, 'utf8');
        const metaJson = parseBruFileMeta(bruContent);
        file.data = metaJson;
        file.partial = true;
        file.loading = false;
        file.size = sizeInMB(fileStats?.size);
        hydrateRequestWithUuid(file.data, pathname);
        mainWindow.webContents.send('main:collection-tree-updated', 'addFile', file);
      }
      return Promise.reject(error);
    }
  });

  // todo: could be removed
  ipcMain.handle('renderer:load-request', async (event, { collectionUid, pathname }) => {
    let fileStats;
    try {
      fileStats = fs.statSync(pathname);
      if (hasRequestExtension(pathname)) {
        const file = {
          meta: {
            collectionUid,
            pathname,
            name: path.basename(pathname)
          }
        };
        const bruContent = fs.readFileSync(pathname, 'utf8');
        const metaJson = parseBruFileMeta(bruContent);
        file.data = metaJson;
        file.loading = true;
        file.partial = true;
        file.size = sizeInMB(fileStats?.size);
        hydrateRequestWithUuid(file.data, pathname);
        mainWindow.webContents.send('main:collection-tree-updated', 'addFile', file);
        file.data = parseRequest(bruContent);
        file.partial = false;
        file.loading = true;
        file.size = sizeInMB(fileStats?.size);
        hydrateRequestWithUuid(file.data, pathname);
        mainWindow.webContents.send('main:collection-tree-updated', 'addFile', file);
      }
    } catch (error) {
      if (hasRequestExtension(pathname)) {
        const file = {
          meta: {
            collectionUid,
            pathname,
            name: path.basename(pathname)
          }
        };
        const bruContent = fs.readFileSync(pathname, 'utf8');
        const metaJson = parseBruFileMeta(bruContent);
        file.data = metaJson;
        file.partial = true;
        file.loading = false;
        file.size = sizeInMB(fileStats?.size);
        hydrateRequestWithUuid(file.data, pathname);
        mainWindow.webContents.send('main:collection-tree-updated', 'addFile', file);
      }
      return Promise.reject(error);
    }
  });

  ipcMain.handle('renderer:load-large-request', async (event, { collectionUid, pathname }) => {
    let fileStats;
    if (!hasBruExtension(pathname)) {
      return;
    }

    const file = {
      meta: {
        collectionUid,
        pathname,
        name: path.basename(pathname)
      }
    };

    try {
      fileStats = fs.statSync(pathname);

      const bruContent = fs.readFileSync(pathname, 'utf8');
      const metaJson = parseBruFileMeta(bruContent);

      file.data = metaJson;
      file.partial = false;
      file.loading = true;
      file.size = sizeInMB(fileStats?.size);
      hydrateRequestWithUuid(file.data, pathname);
      await mainWindow.webContents.send('main:collection-tree-updated', 'addFile', file);

      try {
        const parsedData = await parseLargeRequestWithRedaction(bruContent, 'bru');

        file.data = parsedData;
        file.loading = false;
        file.partial = false;
        file.size = sizeInMB(fileStats?.size);
        hydrateRequestWithUuid(file.data, pathname);
        await mainWindow.webContents.send('main:collection-tree-updated', 'addFile', file);
      } catch (parseError) {
        file.data = metaJson;
        file.partial = true;
        file.loading = false;
        file.size = sizeInMB(fileStats?.size);
        hydrateRequestWithUuid(file.data, pathname);
        await mainWindow.webContents.send('main:collection-tree-updated', 'addFile', file);
        throw parseError;
      }
    } catch (error) {
      return Promise.reject(error);
    }
  });

  ipcMain.handle('renderer:mount-collection', async (event, { collectionUid, collectionPathname, brunoConfig, workspacePathname, prioritizedPathname }) => {
    let tempDirectoryPath = null;
    try {
      // Ensure the transient base directory exists
      const transientBase = transientManager.getDirectoryBase();
      if (!fs.existsSync(transientBase)) {
        fs.mkdirSync(transientBase, { recursive: true });
      }
      tempDirectoryPath = fs.mkdtempSync(getTransientCollectionPrefix());
      const metadata = {
        collectionPath: collectionPathname
      };
      fs.writeFileSync(path.join(tempDirectoryPath, 'metadata.json'), JSON.stringify(metadata));
      const {
        size,
        filesCount,
        maxFileSize
      } = await getCollectionStats(collectionPathname);

      const shouldLoadCollectionAsync
        = (size > MAX_COLLECTION_SIZE_IN_MB)
          || (filesCount > MAX_COLLECTION_FILES_COUNT)
          || (maxFileSize > MAX_SINGLE_FILE_SIZE_IN_COLLECTION_IN_MB);

      watcher.addWatcher(mainWindow, collectionPathname, collectionUid, brunoConfig, false, shouldLoadCollectionAsync, { workspacePathname: workspacePathname || null, prioritizedPathname: prioritizedPathname || null });

      // Add watcher for transient directory
      watcher.addTempDirectoryWatcher(mainWindow, tempDirectoryPath, collectionUid, collectionPathname);
    } catch (error) {
      mainWindow.webContents.send('main:collection-mounted', { collectionUid, error: error?.message || 'Failed to mount collection' });
      throw error;
    }

    return tempDirectoryPath;
  });

  ipcMain.handle('renderer:mount-workspace-scratch', async (event, { workspaceUid, workspacePath }) => {
    try {
      // Ensure the transient base directory exists
      const transientBase = transientManager.getDirectoryBase();
      if (!fs.existsSync(transientBase)) {
        fs.mkdirSync(transientBase, { recursive: true });
      }
      const tempDirectoryPath = fs.mkdtempSync(getTransientScratchPrefix());
      registerScratchCollectionPath(tempDirectoryPath);

      const collectionRoot = {
        meta: {
          name: 'Scratch'
        }
      };

      const brunoConfig = {
        opencollection: '1.0.0',
        name: 'Scratch',
        type: 'collection',
        ignore: ['node_modules', '.git']
      };

      const content = stringifyCollection(collectionRoot, brunoConfig, { format: 'yml' });
      await writeFile(path.join(tempDirectoryPath, 'opencollection.yml'), content);

      const metadata = {
        workspaceUid,
        workspacePath,
        type: 'scratch'
      };
      fs.writeFileSync(path.join(tempDirectoryPath, 'metadata.json'), JSON.stringify(metadata));

      return tempDirectoryPath;
    } catch (error) {
      console.error('Error mounting workspace scratch collection:', error);
      throw error;
    }
  });

  ipcMain.handle('renderer:add-collection-watcher', async (event, { collectionPath, collectionUid, brunoConfig }) => {
    if (!watcher || !mainWindow) {
      throw new Error('Watcher or mainWindow not available');
    }

    try {
      const { size, filesCount, maxFileSize } = await getCollectionStats(collectionPath);

      const shouldLoadCollectionAsync
        = (size > MAX_COLLECTION_SIZE_IN_MB)
          || (filesCount > MAX_COLLECTION_FILES_COUNT)
          || (maxFileSize > MAX_SINGLE_FILE_SIZE_IN_COLLECTION_IN_MB);

      watcher.addWatcher(mainWindow, collectionPath, collectionUid, brunoConfig, false, shouldLoadCollectionAsync);

      return { success: true };
    } catch (error) {
      console.error('Error adding collection watcher:', error);
      throw error;
    }
  });

  ipcMain.handle('renderer:save-scratch-request', async (event, { sourcePathname, targetDirname, targetFilename, request }) => {
    try {
      if (!fs.existsSync(sourcePathname)) {
        throw new Error(`Source path: ${sourcePathname} does not exist`);
      }

      if (!fs.existsSync(targetDirname)) {
        throw new Error(`Target directory: ${targetDirname} does not exist`);
      }

      validatePathIsInsideCollection(targetDirname);

      const collectionPath = findCollectionPathByItemPath(targetDirname);
      if (!collectionPath) {
        throw new Error('Could not determine collection for target directory');
      }
      const format = getCollectionFormat(collectionPath);

      const filename = targetFilename || path.basename(sourcePathname);
      const filenameWithoutExt = filename.replace(/\.(bru|yml)$/, '');

      if (!validateName(filenameWithoutExt)) {
        throw new Error(`${filenameWithoutExt} is not a valid filename`);
      }

      const content = await stringifyRequestViaWorker(request, { format });

      const { pathname: targetPathname } = await writeFileUnique(targetDirname, filenameWithoutExt, format, content);

      if (request.examples) {
        syncExampleUidsCache(collectionPath, request.examples);
      }

      return { newPathname: targetPathname };
    } catch (error) {
      console.error('Error saving scratch request:', error);
      return Promise.reject(error);
    }
  });

  ipcMain.handle('renderer:show-in-folder', async (event, filePath) => {
    try {
      if (!filePath) {
        throw new Error('File path is required');
      }
      shell.showItemInFolder(filePath);
    } catch (error) {
      console.error('Error in show-in-folder: ', error);
      throw error;
    }
  });

  // Implement the Postman to Bruno conversion handler
  ipcMain.handle('renderer:convert-postman-to-bruno', async (event, postmanCollection, options = {}) => {
    try {
      return await postmanToBruno(postmanCollection, {
        useWorkers: true,
        // preserve scripts without any pm.* -> bru.* translation
        preserveScripts: !!options.preserveScripts
      });
    } catch (error) {
      console.error('Error converting Postman to Bruno:', error);
      return Promise.reject(error);
    }
  });

  ipcMain.handle('renderer:install-postman-packages', async (_event, collectionPathname, packages) => {
    if (typeof collectionPathname !== 'string' || !collectionPathname) {
      throw new Error('collectionPathname is required');
    }
    if (!Array.isArray(packages) || packages.length === 0) {
      throw new Error('packages must be a non-empty array');
    }
    if (!fs.existsSync(collectionPathname) || !fs.statSync(collectionPathname).isDirectory()) {
      throw new Error(`Collection path does not exist: ${collectionPathname}`);
    }

    const invalid = packages.filter((p) => !isValidNpmPackageName(p));
    if (invalid.length > 0) {
      throw new Error(`Invalid package name(s): ${invalid.join(', ')}`);
    }

    await waitForShellEnv();
    return runNpmInstall({ collectionPath: collectionPathname, packages });
  });

  ipcMain.handle('renderer:get-collection-json', (event, collectionPath) => {
    if (typeof collectionPath !== 'string' || !collectionPath) {
      throw new Error('collectionPath is required');
    }
    if (!fs.existsSync(collectionPath) || !fs.statSync(collectionPath).isDirectory()) {
      throw new Error(`Collection path does not exist: ${collectionPath}`);
    }

    return readCollectionForApiSpec(collectionPath);
  });

  ipcMain.handle('renderer:export-collection-zip', async (event, collectionPath, collectionName) => {
    try {
      if (!collectionPath || !fs.existsSync(collectionPath)) {
        throw new Error('Collection path does not exist');
      }

      const defaultFileName = `${sanitizeName(collectionName)}.zip`;
      const { filePath, canceled } = await dialog.showSaveDialog(mainWindow, {
        title: 'Export Collection as ZIP',
        defaultPath: defaultFileName,
        filters: [{ name: 'Zip Files', extensions: ['zip'] }]
      });

      if (canceled || !filePath) {
        return { success: false, canceled: true };
      }

      const ignoredDirectories = ['node_modules', '.git'];

      await new Promise((resolve, reject) => {
        const output = fs.createWriteStream(filePath);
        const archive = archiver('zip', { zlib: { level: 9 } });

        output.on('close', () => {
          resolve();
        });

        archive.on('error', (err) => {
          reject(err);
        });

        archive.pipe(output);

        const addDirectoryToArchive = (dirPath, archivePath) => {
          const entries = fs.readdirSync(dirPath, { withFileTypes: true });

          for (const entry of entries) {
            const fullPath = path.join(dirPath, entry.name);
            const entryArchivePath = archivePath ? path.join(archivePath, entry.name) : entry.name;

            if (entry.isDirectory()) {
              if (!ignoredDirectories.includes(entry.name.toLowerCase())) {
                addDirectoryToArchive(fullPath, entryArchivePath);
              }
            } else {
              archive.file(fullPath, { name: entryArchivePath });
            }
          }
        };

        addDirectoryToArchive(collectionPath, '');
        archive.finalize();
      });

      return { success: true, filePath };
    } catch (error) {
      throw error;
    }
  });

  ipcMain.handle('renderer:export-collection-yaml', async (event, collectionName, content) => {
    return exportCollectionYaml(mainWindow, collectionName, content);
  });

  ipcMain.handle('renderer:export-collection-postman', async (event, dirPath, fileName, content, overwrite = false) => {
    try {
      if (!dirPath || !fs.existsSync(dirPath)) {
        throw new Error('Export location does not exist');
      }

      // ensure the resolved path is inside the export directory
      const resolvedDir = path.resolve(dirPath);
      const filePath = path.resolve(resolvedDir, fileName);
      if (!filePath.startsWith(resolvedDir + path.sep) && filePath !== resolvedDir) {
        throw new Error('Invalid file name');
      }

      if (!overwrite && fs.existsSync(filePath)) {
        throw new Error(`path: ${filePath} already exists`);
      }

      await writeFile(filePath, content);

      return { success: true, filePath };
    } catch (error) {
      return Promise.reject(error);
    }
  });

  ipcMain.handle('renderer:is-bruno-collection-zip', async (event, zipFilePath) => {
    try {
      const zip = new AdmZip(zipFilePath);
      const entries = zip.getEntries().map((e) => e.entryName);

      return entries.some(
        (name) =>
          name === 'bruno.json'
          || name === 'opencollection.yml'
          || /^[^/]+\/bruno\.json$/.test(name)
          || /^[^/]+\/opencollection\.yml$/.test(name)
      );
    } catch {
      return false;
    }
  });

  ipcMain.handle('renderer:import-collection-zip', async (event, zipFilePath, collectionLocation) => {
    try {
      if (!fs.existsSync(zipFilePath)) {
        throw new Error('ZIP file does not exist');
      }

      if (!collectionLocation || !fs.existsSync(collectionLocation)) {
        throw new Error('Collection location does not exist');
      }

      const tempDir = path.join(os.tmpdir(), `bruno_zip_import_${Date.now()}`);
      await fsExtra.ensureDir(tempDir);

      const MAX_SYMLINK_PATH_LENGTH = 60;
      const SYMLINK_PATH_HEAD_LENGTH = 20;

      // Validates that no symlinks point outside the base directory
      const validateNoExternalSymlinks = (dir, baseDir) => {
        const entries = fs.readdirSync(dir, { withFileTypes: true });
        for (const entry of entries) {
          const fullPath = path.join(dir, entry.name);
          const stat = fs.lstatSync(fullPath);

          if (stat.isSymbolicLink()) {
            const linkTarget = fs.readlinkSync(fullPath);
            const resolvedTarget = path.resolve(path.dirname(fullPath), linkTarget);
            if (!resolvedTarget.startsWith(baseDir + path.sep) && resolvedTarget !== baseDir) {
              const symlinkPath = posixifyPath(path.relative(baseDir, fullPath));
              // Shorten long paths in the middle so the top folder and the file name stay visible in the toast
              const tailLength = MAX_SYMLINK_PATH_LENGTH - SYMLINK_PATH_HEAD_LENGTH - 3; // 3 is the length of "..."
              const displayPath = symlinkPath.length > MAX_SYMLINK_PATH_LENGTH
                ? `${symlinkPath.slice(0, SYMLINK_PATH_HEAD_LENGTH)}...${symlinkPath.slice(-tailLength)}`
                : symlinkPath;
              throw new Error(`The ZIP file contains a symlink "${displayPath}" that points outside the collection directory`);
            }
          }

          if (stat.isDirectory() && !stat.isSymbolicLink()) {
            validateNoExternalSymlinks(fullPath, baseDir);
          }
        }
      };

      try {
        await extractZip(zipFilePath, { dir: tempDir });

        validateNoExternalSymlinks(tempDir, tempDir);
        await removeGitMetadata(tempDir);

        const extractedItems = fs.readdirSync(tempDir);
        let collectionDir = tempDir;

        if (extractedItems.length === 1) {
          const singleItem = path.join(tempDir, extractedItems[0]);
          const singleItemStat = fs.lstatSync(singleItem);
          if (singleItemStat.isDirectory() && !singleItemStat.isSymbolicLink()) {
            collectionDir = singleItem;
          }
        }

        const brunoJsonPath = path.join(collectionDir, 'bruno.json');
        const openCollectionYmlPath = path.join(collectionDir, 'opencollection.yml');

        if (!fs.existsSync(brunoJsonPath) && !fs.existsSync(openCollectionYmlPath)) {
          throw new Error('Invalid collection: Neither bruno.json nor opencollection.yml found in the ZIP file');
        }

        // Ensure config files are not symlinks
        if (fs.existsSync(brunoJsonPath) && fs.lstatSync(brunoJsonPath).isSymbolicLink()) {
          throw new Error('Security error: bruno.json cannot be a symbolic link');
        }
        if (fs.existsSync(openCollectionYmlPath) && fs.lstatSync(openCollectionYmlPath).isSymbolicLink()) {
          throw new Error('Security error: opencollection.yml cannot be a symbolic link');
        }

        let collectionName = 'Imported Collection';
        let brunoConfig = { name: collectionName, version: '1', type: 'collection', ignore: ['node_modules', '.git'] };
        if (fs.existsSync(openCollectionYmlPath)) {
          try {
            const content = fs.readFileSync(openCollectionYmlPath, 'utf8');
            const parsed = parseCollection(content, { format: 'yml' });
            brunoConfig = parsed.brunoConfig || brunoConfig;
            collectionName = brunoConfig.name || collectionName;
          } catch (e) {
            console.error(`Error parsing opencollection.yml at ${openCollectionYmlPath}:`, e);
          }
        } else if (fs.existsSync(brunoJsonPath)) {
          try {
            brunoConfig = JSON.parse(fs.readFileSync(brunoJsonPath, 'utf8'));
            collectionName = brunoConfig.name || collectionName;
          } catch (e) {
            console.error(`Error parsing bruno.json at ${brunoJsonPath}:`, e);
          }
        }

        let sanitizedName = sanitizeName(collectionName);
        if (!sanitizedName) {
          sanitizedName = `untitled-${Date.now()}`;
        }
        let finalCollectionPath = path.join(collectionLocation, sanitizedName);
        let counter = 1;
        while (fs.existsSync(finalCollectionPath)) {
          finalCollectionPath = path.join(collectionLocation, `${sanitizedName} (${counter})`);
          counter++;
        }

        await fsExtra.move(collectionDir, finalCollectionPath);
        if (tempDir !== collectionDir) {
          await fsExtra.remove(tempDir).catch(() => { });
        }

        const uid = generateUidBasedOnHash(finalCollectionPath);
        brunoConfig = await transformBrunoConfigAfterRead(brunoConfig, finalCollectionPath);
        const { size, filesCount } = await getCollectionStats(finalCollectionPath);
        brunoConfig.size = size;
        brunoConfig.filesCount = filesCount;

        mainWindow.webContents.send('main:collection-opened', finalCollectionPath, uid, brunoConfig);
        ipcMain.emit('main:collection-opened', mainWindow, finalCollectionPath, uid, brunoConfig);
        recordRecentCollectionsOpened([{ path: finalCollectionPath, name: brunoConfig.name }]);

        return finalCollectionPath;
      } catch (error) {
        await fsExtra.remove(tempDir).catch(() => { });
        throw error;
      }
    } catch (error) {
      throw error;
    }
  });
};

const registerMainEventHandlers = (mainWindow) => {
  const triggerOpenCollection = () => {
    if (mainWindow) {
      mainWindow.webContents.send('main:open-collection');
    }
  };

  ipcMain.on('renderer:open-collection', triggerOpenCollection);
  ipcMain.on('menu:open-collection', triggerOpenCollection);

  ipcMain.on('main:open-docs', () => {
    const docsURL = 'https://docs.usebruno.com';
    shell.openExternal(docsURL);
  });

  ipcMain.on('main:collection-opened', async (win, pathname, uid, brunoConfig) => {
    app.addRecentDocument(pathname);
  });

  // The app listen for this event and allows the user to save unsaved requests before closing the app
  ipcMain.on('main:start-quit-flow', () => {
    mainWindow.webContents.send('main:start-quit-flow');
  });

  ipcMain.handle('main:complete-quit-flow', () => {
    mainWindow.destroy();
  });

  ipcMain.handle('main:force-quit', () => {
    process.exit();
  });
};

const registerCollectionsIpc = (mainWindow, watcher) => {
  registerRendererEventHandlers(mainWindow, watcher);
  registerMainEventHandlers(mainWindow, watcher);
};

module.exports = registerCollectionsIpc;
