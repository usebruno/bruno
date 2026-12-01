import gitUrlParse from 'git-url-parse';

const isGitUrl = (str) => {
  try {
    const parsed = gitUrlParse(str);

    if (!parsed) {
      return false;
    }

    // Validate that it has the essential parts of a git URL and uses valid protocols
    const validProtocols = ['git', 'ssh', 'http', 'https'];
    return !!(
      parsed
      && parsed.owner
      && parsed.source
      && validProtocols.includes(parsed.protocol)
    );
  } catch (error) {
    return false;
  }
};

export const getRepoNameFromUrl = (url) => {
  try {
    const parsedUrl = gitUrlParse(url);
    return parsedUrl.name;
  } catch (error) {
    throw new Error('Invalid Git URL');
  }
};

export const toSshRepositoryUrl = (url) => {
  if (typeof url !== 'string') {
    return null;
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(url.trim());
  } catch {
    return null;
  }
  if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
    return null;
  }

  const repositoryPath = parsedUrl.pathname.replace(/^\/+|\/+$/g, '');
  if (!repositoryPath) {
    return null;
  }

  const sshPath = repositoryPath.endsWith('.git') ? repositoryPath : `${repositoryPath}.git`;
  return `git@${parsedUrl.hostname}:${sshPath}`;
};

const MISSING_HTTPS_CREDENTIALS_PATTERN = /could not read (?:Username|Password) for '[^']*': ([^\n]+)/i;

export const getMissingHttpsCredentialsReason = (gitErrorMessage) => {
  if (typeof gitErrorMessage !== 'string') {
    return null;
  }
  const match = gitErrorMessage.match(MISSING_HTTPS_CREDENTIALS_PATTERN);
  return match ? match[1] : null;
};

export const containsGitHubToken = (remoteUrl) => {
  const GITHUB_TOKEN_REGEX = /(ghp_|gho_|ghu_|ghs_|ghr_)[A-Za-z0-9_]{30,}/;
  return GITHUB_TOKEN_REGEX.test(remoteUrl);
};

export const getSafeGitRemoteUrls = (remotes = []) => {
  const remoteUrls = remotes
    ?.map((remote) => remote?.refs?.fetch)
    ?.filter((url) => typeof url === 'string' && url?.trim()?.length > 0);

  const safeRemoteUrls = remoteUrls
    ?.filter((remoteUrl) => !containsGitHubToken(remoteUrl));
  return safeRemoteUrls || [];
};

export const isGitRepositoryUrl = (url) => {
  try {
    if (!url || typeof url !== 'string') {
      return false;
    }

    // First try the URL as-is
    if (isGitUrl(url)) {
      return true;
    }

    return false;
  } catch {
    return false;
  }
};
