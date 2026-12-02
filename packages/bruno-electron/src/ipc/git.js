const { ipcMain } = require('electron');
const {
  cloneGitRepository,
  getCollectionGitRepoUrl,
  listBranchesForRemoteUrl,
  listSshPrivateKeys
} = require('../utils/git');
const { createDirectory, removeDirectory } = require('../utils/filesystem');

const getCollectionGitRemoteUrl = async (collectionPath) => {
  try {
    const url = await getCollectionGitRepoUrl(collectionPath);
    return url || null;
  } catch (error) {
    return null;
  }
};

// git reads a dash-leading url as a command option, not a repository
const assertNotGitOption = (repositoryUrl) => {
  if (typeof repositoryUrl === 'string' && repositoryUrl.startsWith('-')) {
    throw new Error('Repository URL is not valid');
  }
};

const handleListRemoteBranches = async (event, { url }) => {
  const repositoryUrl = typeof url === 'string' ? url.trim() : '';
  if (!repositoryUrl) {
    throw new Error('Repository URL is required');
  }
  assertNotGitOption(repositoryUrl);

  return listBranchesForRemoteUrl({ url: repositoryUrl });
};

const handleCloneGitRepository = async (mainWindow, { url, path, processUid, branch, sshKeyName }) => {
  const repositoryUrl = typeof url === 'string' ? url.trim() : url;
  assertNotGitOption(repositoryUrl);
  let directoryCreated = false;
  try {
    await createDirectory(path);
    directoryCreated = true;
    await cloneGitRepository(mainWindow, { url: repositoryUrl, path, processUid, branch, sshKeyName });
    return 'Repository cloned successfully';
  } catch (error) {
    if (directoryCreated) {
      await removeDirectory(path);
    }
    return Promise.reject(error);
  }
};

const registerGitIpc = (mainWindow) => {
  ipcMain.handle('renderer:clone-git-repository', (event, options) => handleCloneGitRepository(mainWindow, options));

  ipcMain.handle('renderer:get-collection-git-remote-url', (event, collectionPath) =>
    getCollectionGitRemoteUrl(collectionPath)
  );

  ipcMain.handle('renderer:list-remote-branches-for-url', handleListRemoteBranches);

  ipcMain.handle('renderer:list-ssh-keys', () => listSshPrivateKeys());
};

module.exports = registerGitIpc;
module.exports.getCollectionGitRemoteUrl = getCollectionGitRemoteUrl;
module.exports.handleListRemoteBranches = handleListRemoteBranches;
module.exports.handleCloneGitRepository = handleCloneGitRepository;
