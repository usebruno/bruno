import {
  containsGitHubToken,
  getMissingHttpsCredentialsReason,
  getSafeGitRemoteUrls,
  hasUrlCredentials,
  isGitRepositoryUrl,
  isPasteIntoUrlHost,
  isSshAccessError,
  toHttpsRepositoryUrl,
  toSshRepositoryUrl
} from './index';

describe('hasUrlCredentials', () => {
  it.each([
    ['https://ghp_token@github.com/acme/api.git', true],
    ['https://user:pass@github.com/acme/api.git', true],
    ['https://github_pat_11ABCDEFG0abcdefghij@github.com/acme/api.git', true],
    ['https://glpat-abcdefghij1234567890@gitlab.com/acme/api.git', true],
    ['https://ATBB1234567890abcdef@bitbucket.org/ws/repo.git', true],
    ['https://abcdefghijklmnopqrstuvwxyz0123456789@dev.azure.com/org/project/_git/repo', true],
    ['https://user:@github.com/acme/api.git', true],
    ['ghp_token@github.com:acme/api.git', true],
    ['ssh://ghp_token@github.com/acme/api.git', true],
    ['  https://ghp_token@github.com/acme/api.git  ', true],
    ['git+https://ghp_token@github.com/acme/api.git', true],
    ['git://ghp_token@github.com/acme/api.git', true],
    ['https://ghp_token@github.com:abc/acme/api.git', true],
    ['https://ghp_token@github.com\\acme\\api.git', true],
    ['ssh://git:ghp_token@github.com/acme/api.git', true],
    ['user:pass@github.com:acme/api.git', true],
    ['https:/ghp_token@github.com/acme/api.git', true],
    ['https:ghp_token@github.com/acme/api.git', true],
    ['https:///ghp_token@github.com/acme/api.git', true],
    ['http:/user:pass@github.com/acme/api.git', true],
    ['https://github.com/acme/api.git', false],
    ['http://user@example.com/acme/api.git', false],
    ['https://jdoe@bitbucket.org/ws/repo.git', false],
    ['https://org@dev.azure.com/org/project/_git/repo', false],
    ['  https://jdoe@bitbucket.org/ws/repo.git  ', false],
    ['https://github.com/acme/api.git?ref=a@b', false],
    ['ssh://git@github.com/acme/api.git', false],
    ['git@github.com:acme/api.git', false],
    ['github.com/acme/api', false],
    ['', false],
    [null, false]
  ])('%p -> %p', (url, expected) => {
    expect(hasUrlCredentials(url)).toBe(expected);
  });
});

describe('isPasteIntoUrlHost', () => {
  const URL = 'https://github.com/acme/api.git';
  const HOST_START = 'https://'.length;
  const HOST_END = 'https://github.com'.length;

  it.each([
    ['a token before the host', URL, HOST_START, 'ghp_abc123', true],
    ['text in the middle of the host', URL, HOST_START + 3, 'abc', true],
    ['text right after the host', URL, HOST_END, '.example', true],
    ['a token before the host of a URL with spaces before it', `  ${URL}`, HOST_START + 2, 'ghp_abc123', true],
    ['text after the host, in the path', URL, HOST_END + 1, 'org', false],
    ['text with a path into the host', URL, HOST_START, 'gitlab.com/acme', false],
    ['a whole URL into an empty field', '', 0, URL, false],
    ['text into the scheme', URL, 2, 'x', false],
    ['text into a URL without a scheme', 'git@github.com:acme/api.git', 4, 'ghp_abc123', false]
  ])('%s -> %p', (_name, value, selectionStart, pastedText, expected) => {
    expect(isPasteIntoUrlHost({ value, selectionStart, pastedText })).toBe(expected);
  });
});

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

  test.each([
    'https://git.company.com/payments.git',
    'https://git.company.com/payments',
    'http://localhost:3000/payments.git',
    'http://192.168.1.10:8080/payments.git',
    'https://jdoe@git.company.com/payments.git'
  ])('should return true for a repository at the root of a self-hosted server: %s', (url) => {
    expect(isGitRepositoryUrl(url)).toBe(true);
  });

  test.each([
    'https://git.company.com',
    'https://git.company.com/',
    'payments',
    '/srv/git/payments.git',
    'file:///srv/git/payments.git',
    'ftp://git.company.com/payments.git'
  ])('should return false for a URL with no repository name or an unsupported protocol: %s', (url) => {
    expect(isGitRepositoryUrl(url)).toBe(false);
  });

  test.each([
    'https://jdoe@git.company.com',
    'https://jdoe@git.company.com/',
    'https://jdoe:secret@git.company.com',
    'http://jdoe@192.168.1.10:8080',
    'ssh://git@git.company.com/'
  ])('should return false for a URL with a username but no repository name: %s', (url) => {
    expect(isGitRepositoryUrl(url)).toBe(false);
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

describe('toHttpsRepositoryUrl', () => {
  test.each([
    ['git@github.com:acme/api.git', 'https://github.com/acme/api.git'],
    ['git@github.com:usebruno/bruno', 'https://github.com/usebruno/bruno.git'],
    ['  git@gitlab.com:group/sub/repo.git  ', 'https://gitlab.com/group/sub/repo.git'],
    ['github.com:usebruno/bruno.git', 'https://github.com/usebruno/bruno.git'],
    ['ssh://git@github.com/usebruno/bruno.git', 'https://github.com/usebruno/bruno.git'],
    ['ssh://git@bitbucket.org/team/repo/', 'https://bitbucket.org/team/repo.git'],
    ['git@git.company.co.uk:team/repo.git', 'https://git.company.co.uk/team/repo.git']
  ])('rewrites %s to %s', (sshUrl, httpsUrl) => {
    expect(toHttpsRepositoryUrl(sshUrl)).toBe(httpsUrl);
  });

  test.each([
    ['an ssh:// url on a custom port, whose HTTPS address cannot be guessed', 'ssh://git@git.internal:7999/team/repo.git'],
    ['an https url', 'https://github.com/usebruno/bruno.git'],
    ['an scp-style url without a repository path', 'git@github.com:'],
    ['an ssh:// url without a repository path', 'ssh://git@github.com/'],
    ['a non-string value', null],
    ['a host alias from the SSH config', 'git@github-work:acme/api.git'],
    ['a host alias that ends after a real domain', 'git@github.com-work:acme/api.git'],
    ['a host alias on GitLab\'s domain', 'git@gitlab.com-personal:acme/api.git'],
    ['an IP address host', 'git@10.0.0.5:team/repo.git'],
    ['GitHub\'s SSH-only host', 'ssh://git@ssh.github.com/acme/api.git'],
    ['GitLab\'s SSH-over-443 host', 'git@altssh.gitlab.com:acme/api.git'],
    ['an Azure DevOps SSH link', 'git@ssh.dev.azure.com:v3/acme/project/api'],
    ['an older Azure DevOps SSH link', 'git@vs-ssh.visualstudio.com:v3/acme/project/api'],
    ['a host with # and @ in it', 'git@evil.com#@github.com:acme/api.git'],
    ['a host with ? in it', 'git@evil.com?github.com:acme/api.git']
  ])('returns null for %s', (_label, url) => {
    expect(toHttpsRepositoryUrl(url)).toBeNull();
  });
});

describe('isSshAccessError', () => {
  test.each([
    ['no SSH key for the host', 'Error invoking remote method \'renderer:list-remote-branches-for-url\': Error: git@github.com: Permission denied (publickey).\r\nfatal: Could not read from remote repository.'],
    ['an untrusted host key', 'Host key verification failed.\r\nfatal: Could not read from remote repository.'],
    ['no SSH program on the computer', 'error: cannot run ssh: No such file or directory\nfatal: unable to fork'],
    ['no SSH program on Windows', 'error: cannot spawn ssh: No such file or directory\nfatal: unable to fork'],
    ['no key the server accepts', 'git@git.internal: Permission denied (publickey,password).'],
    ['no shared authentication method', 'Received disconnect from 10.0.0.1 port 22:2: Too many authentication failures\nno supported authentication methods available (server sent: publickey)']
  ])('is true for %s', (_label, message) => {
    expect(isSshAccessError(message)).toBe(true);
  });

  test.each([
    ['missing HTTPS credentials', 'fatal: could not read Username for \'https://github.com\': terminal prompts disabled'],
    ['a missing repository', 'remote: Repository not found.\nfatal: repository \'https://github.com/acme/missing.git/\' not found'],
    ['an unreachable host', 'fatal: unable to access \'http://127.0.0.1:9/missing.git/\': Failed to connect to 127.0.0.1 port 9'],
    ['a non-string value', undefined],
    ['a changed host key, which can mean someone is intercepting the connection', '@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@\n@    WARNING: REMOTE HOST IDENTIFICATION HAS CHANGED!     @\n@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@\nIT IS POSSIBLE THAT SOMEONE IS DOING SOMETHING NASTY!\nHost key verification failed.\r\nfatal: Could not read from remote repository.']
  ])('is false for %s', (_label, message) => {
    expect(isSshAccessError(message)).toBe(false);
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
