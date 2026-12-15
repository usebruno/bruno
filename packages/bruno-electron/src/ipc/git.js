const { ipcMain } = require('electron');
const {
  cloneGitRepository,
  getCollectionGitRepoUrl,
  getCollectionGitStatus,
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

const toRepositoryUrl = (url) => {
  const repositoryUrl = typeof url === 'string' ? url.trim() : '';
  if (!repositoryUrl) {
    throw new Error('Repository URL is required');
  }
  // git reads a dash-leading url as a command option, not a repository
  if (repositoryUrl.startsWith('-')) {
    throw new Error('Repository URL is not valid');
  }
  return repositoryUrl;
};

const handleListRemoteBranches = async (event, { url }) => {
  return listBranchesForRemoteUrl({ url: toRepositoryUrl(url) });
};

const handleCloneGitRepository = async (mainWindow, { url, path, processUid, branch, sshKeyName }) => {
  const repositoryUrl = toRepositoryUrl(url);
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

  ipcMain.handle('renderer:get-collection-git-status', (event, collectionPath) =>
    getCollectionGitStatus(collectionPath)
  );

  ipcMain.handle('renderer:list-remote-branches-for-url', handleListRemoteBranches);

  ipcMain.handle('renderer:list-ssh-keys', () => listSshPrivateKeys());
};

module.exports = registerGitIpc;
module.exports.getCollectionGitRemoteUrl = getCollectionGitRemoteUrl;
module.exports.handleListRemoteBranches = handleListRemoteBranches;
module.exports.handleCloneGitRepository = handleCloneGitRepository;
