const fs = require('node:fs/promises');
const path = require('node:path');
const AdmZip = require('adm-zip');
const yaml = require('js-yaml');
const { isGitMetadataName, isValidCollectionDirectory } = require('./filesystem');
const { readWorkspaceConfig, resolveWorkspaceCollectionPaths, validateWorkspaceConfig } = require('./workspace-config');

const WORKSPACE_FILE_NAME = 'workspace.yml';
const MAX_WORKSPACE_FILE_BYTES = 1024 * 1024;
const MAX_WORKSPACE_ZIP_BYTES = 20 * 1024 * 1024;

const getPathApi = () => (process.platform === 'win32' ? path.win32 : path.posix);

const isShareOutsideFolder = (folderPath, collectionPath) => {
  if (process.platform !== 'win32') {
    return false;
  }
  const windowsPath = path.win32.normalize(collectionPath);
  if (!windowsPath.startsWith('\\\\')) {
    return false;
  }
  const relativePath = path.win32.relative(folderPath, windowsPath);
  return relativePath === '..' || relativePath.startsWith('..\\') || path.win32.isAbsolute(relativePath);
};

const isWorkspaceFolder = async (folderPath) => {
  const workspaceFilePath = path.join(folderPath, WORKSPACE_FILE_NAME);
  try {
    if ((await fs.stat(workspaceFilePath)).size > MAX_WORKSPACE_FILE_BYTES) {
      return false;
    }
    return validateWorkspaceConfig(yaml.load(await fs.readFile(workspaceFilePath, 'utf8')));
  } catch (error) {
    return false;
  }
};

const readWorkspaceCollections = async (folderPath) => {
  if (!(await isWorkspaceFolder(folderPath))) {
    return null;
  }
  try {
    const workspaceCollections = resolveWorkspaceCollectionPaths(folderPath, readWorkspaceConfig(folderPath).collections);
    const collectionPaths = workspaceCollections
      .filter((collection) => !isShareOutsideFolder(folderPath, collection.path) && isValidCollectionDirectory(collection.path))
      .map((collection) => getPathApi().normalize(collection.path));
    return { collectionPaths, missingCollectionCount: workspaceCollections.length - collectionPaths.length };
  } catch (error) {
    return { collectionPaths: [], missingCollectionCount: 0 };
  }
};

const findWorkspaceFileEntry = (entries) => {
  const contentEntries = entries.filter((entry) => !isGitMetadataName(entry.entryName.split('/')[0]));
  const topLevelNames = new Set(contentEntries.map((entry) => entry.entryName.split('/')[0]));
  const [onlyTopLevelName] = topLevelNames;
  const isInOneFolder = topLevelNames.size === 1 && contentEntries.some((entry) => entry.entryName.startsWith(`${onlyTopLevelName}/`));
  const workspaceFilePath = isInOneFolder ? `${onlyTopLevelName}/${WORKSPACE_FILE_NAME}` : WORKSPACE_FILE_NAME;
  return contentEntries.find((entry) => entry.entryName === workspaceFilePath);
};

const isWorkspaceExport = (zip) => {
  try {
    const workspaceFileEntry = findWorkspaceFileEntry(zip.getEntries());
    return Boolean(workspaceFileEntry)
      && workspaceFileEntry.header.size <= MAX_WORKSPACE_FILE_BYTES
      && validateWorkspaceConfig(yaml.load(zip.readAsText(workspaceFileEntry)));
  } catch (error) {
    return false;
  }
};

const isWorkspaceZip = async (zipFilePath) => {
  try {
    if ((await fs.stat(zipFilePath)).size > MAX_WORKSPACE_ZIP_BYTES) {
      return false;
    }
    return isWorkspaceExport(new AdmZip(await fs.readFile(zipFilePath)));
  } catch (error) {
    return false;
  }
};

module.exports = {
  readWorkspaceCollections,
  isWorkspaceExport,
  isWorkspaceZip
};
