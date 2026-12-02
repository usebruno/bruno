const fs = require('node:fs/promises');
const path = require('node:path');
const AdmZip = require('adm-zip');
const yaml = require('js-yaml');
const { isGitMetadataName } = require('./filesystem');
const { validateWorkspaceConfig } = require('./workspace-config');
const { readFileStart } = require('../services/collection-search/read-file-start');

const WORKSPACE_FILE_NAME = 'workspace.yml';
const MAX_WORKSPACE_FILE_BYTES = 1024 * 1024;
const MAX_WORKSPACE_ZIP_BYTES = 20 * 1024 * 1024;

const isWorkspaceFolder = async (folderPath) => {
  const content = await readFileStart(path.join(folderPath, WORKSPACE_FILE_NAME), MAX_WORKSPACE_FILE_BYTES + 1);
  if (Buffer.byteLength(content) > MAX_WORKSPACE_FILE_BYTES) {
    return false;
  }
  try {
    return validateWorkspaceConfig(yaml.load(content));
  } catch (error) {
    return false;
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
  isWorkspaceFolder,
  isWorkspaceExport,
  isWorkspaceZip
};
