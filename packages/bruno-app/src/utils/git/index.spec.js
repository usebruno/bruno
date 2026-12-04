import { containsGitHubToken, getMissingHttpsCredentialsReason, getSafeGitRemoteUrls, isGitRepositoryUrl, toSshRepositoryUrl } from './index';

describe('containsGitHubToken', () => {
  test('should return true for a URL containing a GitHub token', () => {
    expect(containsGitHubToken('https://ghp_abcdefgh1234567890abcdefgh12345678@github.com'))
      .toBe(true);
  });

  test('should return false for a URL without a GitHub token', () => {
    expect(containsGitHubToken('https://github.com/user/repo.git'))
      .toBe(false);
  });

  test('should return false for an empty string', () => {
    expect(containsGitHubToken(''))
      .toBe(false);
  });

  test('should return false for a null value', () => {
    expect(containsGitHubToken(null))
      .toBe(false);
  });

  test('should return false for a URL with a similar but invalid token', () => {
    expect(containsGitHubToken('https://ghz_abcdefgh1234567890@github.com'))
      .toBe(false);
  });
});

describe('getSafeGitRemoteUrls', () => {
  test('should filter out URLs containing GitHub tokens', () => {
    const remotes = [
      { refs: { fetch: 'https://ghp_abcdefgh1234567890abcdefgh12345678@github.com' } },
      { refs: { fetch: 'https://github.com/user/repo.git' } },
      { refs: { fetch: 'git@github.com:user/repo.git' } }
    ];
    expect(getSafeGitRemoteUrls(remotes)).toEqual([
      'https://github.com/user/repo.git',
      'git@github.com:user/repo.git'
    ]);
  });

  test('should return an empty array if all URLs contain GitHub tokens', () => {
    const remotes = [
      { refs: { fetch: 'https://ghp_abcdefgh1234567890abcdefgh12345678@github.com' } },
      { refs: { fetch: 'https://gho_abcdefgh1234567890abcdefgh12345678@github.com' } }
    ];
    expect(getSafeGitRemoteUrls(remotes)).toEqual([]);
  });

  test('should return an empty array if no valid URLs are present', () => {
    const remotes = [
      { refs: { fetch: '' } },
      { refs: { fetch: null } },
      { refs: { fetch: undefined } }
    ];
    expect(getSafeGitRemoteUrls(remotes)).toEqual([]);
  });

  test('should return an empty array if input is null or undefined', () => {
    expect(getSafeGitRemoteUrls(null)).toEqual([]);
    expect(getSafeGitRemoteUrls(undefined)).toEqual([]);
  });

  test('should ignore remotes with no fetch property', () => {
    const remotes = [
      { refs: {} },
      {}
    ];
    expect(getSafeGitRemoteUrls(remotes)).toEqual([]);
  });
});

describe('isGitRepositoryUrl', () => {
  test('should return true for valid HTTPS GitHub URLs', () => {
    expect(isGitRepositoryUrl('https://github.com/user/repo.git')).toBe(true);
    expect(isGitRepositoryUrl('https://github.com/user/repo')).toBe(true); // automatically adds .git suffix
  });

  test('should return true for valid SSH GitHub URLs', () => {
    expect(isGitRepositoryUrl('git@github.com:user/repo.git')).toBe(true);
  });

  test('should return true for custom Git server URLs', () => {
    expect(isGitRepositoryUrl('https://git.example.com/user/repo.git')).toBe(true);
    expect(isGitRepositoryUrl('git@git.example.com:user/repo.git')).toBe(true);
  });

  test('should return false for invalid URLs', () => {
    expect(isGitRepositoryUrl('')).toBe(false);
    expect(isGitRepositoryUrl('not-a-url')).toBe(false);
    expect(isGitRepositoryUrl('https://example.com')).toBe(false);
    expect(isGitRepositoryUrl('ftp://github.com/user/repo.git')).toBe(false);
  });

  test('should return true for HTTPS URLs without .git suffix for valid Git hosts', () => {
    expect(isGitRepositoryUrl('https://github.com/user/repo')).toBe(true);
    expect(isGitRepositoryUrl('https://gitlab.com/user/repo')).toBe(true);
    expect(isGitRepositoryUrl('https://bitbucket.org/user/repo')).toBe(true);
  });

  test('should return false for null or undefined', () => {
    expect(isGitRepositoryUrl(null)).toBe(false);
    expect(isGitRepositoryUrl(undefined)).toBe(false);
  });

  test('should handle malformed URLs gracefully', () => {
    expect(isGitRepositoryUrl('https://')).toBe(false);
    expect(isGitRepositoryUrl('git@')).toBe(false);
    expect(isGitRepositoryUrl('://invalid')).toBe(false);
  });
});

describe('toSshRepositoryUrl', () => {
  test.each([
    ['https://github.com/usebruno/bruno.git', 'git@github.com:usebruno/bruno.git'],
    ['https://github.com/usebruno/bruno', 'git@github.com:usebruno/bruno.git'],
    ['https://github.com/usebruno/bruno/', 'git@github.com:usebruno/bruno.git'],
    ['  https://github.com/usebruno/bruno.git  ', 'git@github.com:usebruno/bruno.git'],
    ['https://user:token@bitbucket.org/team/repo.git', 'git@bitbucket.org:team/repo.git'],
    ['https://gitlab.example.com:8443/group/sub/repo.git', 'git@gitlab.example.com:group/sub/repo.git'],
    ['http://git.internal/team/repo', 'git@git.internal:team/repo.git']
  ])('rewrites %s to %s', (httpsUrl, sshUrl) => {
    expect(toSshRepositoryUrl(httpsUrl)).toBe(sshUrl);
  });

  test.each([
    ['an scp-style SSH url', 'git@github.com:usebruno/bruno.git'],
    ['an ssh:// url', 'ssh://git@github.com/usebruno/bruno.git'],
    ['a url without a repository path', 'https://github.com/'],
    ['a non-string value', null]
  ])('returns null for %s', (_label, url) => {
    expect(toSshRepositoryUrl(url)).toBeNull();
  });
});

describe('getMissingHttpsCredentialsReason', () => {
  test.each([
    [
      'the macOS no-terminal failure',
      'Cloning into \'/tmp/repo\'...\nfatal: could not read Username for \'https://github.com\': Device not configured',
      'Device not configured'
    ],
    [
      'the Linux no-terminal failure',
      'fatal: could not read Username for \'https://github.com\': No such device or address\n',
      'No such device or address'
    ],
    ['disabled terminal prompts', 'fatal: could not read Password for \'https://x@github.com\': terminal prompts disabled', 'terminal prompts disabled']
  ])('reports the reason for %s', (_label, message, reason) => {
    expect(getMissingHttpsCredentialsReason(message)).toBe(reason);
  });

  test.each([
    ['rejected credentials', 'remote: Invalid username or token.\nfatal: Authentication failed for \'https://github.com/o/r.git/\''],
    ['an unreachable host', 'fatal: unable to access \'https://nope.invalid/r.git/\': Could not resolve host: nope.invalid'],
    ['a non-string value', undefined]
  ])('returns null for %s', (_label, message) => {
    expect(getMissingHttpsCredentialsReason(message)).toBeNull();
  });
});
