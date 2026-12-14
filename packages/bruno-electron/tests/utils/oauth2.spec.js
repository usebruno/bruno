jest.mock('../../src/ipc/network/authorize-user-in-window', () => ({}));
jest.mock('../../src/ipc/network/authorize-user-in-system-browser', () => ({}));
jest.mock('../../src/store/preferences', () => ({ preferencesUtil: { shouldUseSystemBrowser: jest.fn(() => false) } }));
jest.mock('../../src/ipc/network/axios-instance', () => ({
  makeAxiosInstance: jest.fn()
}));
jest.mock('../../src/store/oauth2', () => jest.fn(function () {
  this.getCredentialsForCollection = jest.fn();
  this.clearCredentialsForCollection = jest.fn();
  this.updateCredentialsForCollection = jest.fn();
}));

const { makeAxiosInstance } = require('../../src/ipc/network/axios-instance');
const Oauth2Store = require('../../src/store/oauth2');
const {
  getOAuth2TokenUsingAuthorizationCode,
  getOAuth2TokenUsingClientCredentials,
  getOAuth2TokenUsingPasswordCredentials,
  getOAuth2TokenUsingImplicitGrant,
  refreshOauth2Token
} = require('../../src/utils/oauth2');

test.each([
  ['authorization code', getOAuth2TokenUsingAuthorizationCode],
  ['client credentials', getOAuth2TokenUsingClientCredentials],
  ['password', getOAuth2TokenUsingPasswordCredentials]
])('retains cached credentials after a connection failure and retries the %s refresh', async (_grant, getToken) => {
  const store = Oauth2Store.mock.instances[0];
  store.clearCredentialsForCollection.mockClear();
  store.updateCredentialsForCollection.mockClear();
  const stored = { access_token: 'stored-access', refresh_token: 'stored-refresh' };
  const replacement = { access_token: 'new-access', id_token: 'new-id', refresh_token: 'new-refresh' };
  store.getCredentialsForCollection.mockReturnValue(stored);
  const fetchToken = jest.fn()
    .mockRejectedValueOnce(Object.assign(new Error('Connection reset'), { code: 'ECONNRESET' }))
    .mockResolvedValueOnce({ data: replacement });
  makeAxiosInstance.mockReturnValue(fetchToken);
  const options = {
    collectionUid: 'collection',
    certsAndProxyConfigForTokenUrl: {},
    certsAndProxyConfigForRefreshUrl: {},
    request: { oauth2: {
      authorizationUrl: 'https://example.invalid/authorize', accessTokenUrl: 'https://example.invalid/token',
      clientId: 'client', username: 'user', password: 'password', tokenSource: 'id_token',
      autoRefreshToken: true, autoFetchToken: false
    } }
  };

  expect((await getToken(options)).credentials).toEqual(stored);
  expect(store.clearCredentialsForCollection).not.toHaveBeenCalled();
  expect(store.updateCredentialsForCollection).not.toHaveBeenCalled();

  expect((await getToken(options)).credentials).toEqual(replacement);
  expect(fetchToken).toHaveBeenCalledTimes(2);
  expect(fetchToken.mock.calls[1][0].data).toContain('refresh_token=stored-refresh');
  expect(store.updateCredentialsForCollection).toHaveBeenCalledTimes(1);
  expect(store.updateCredentialsForCollection).toHaveBeenCalledWith(expect.objectContaining({
    credentials: expect.objectContaining(replacement)
  }));
});

test('does not reopen implicit authorization for an existing unsupported ID token selection', async () => {
  const stored = { access_token: 'stored-access', expires_in: 3600, created_at: Date.now() };
  Oauth2Store.mock.instances[0].getCredentialsForCollection.mockReturnValue(stored);
  const result = await getOAuth2TokenUsingImplicitGrant({ collectionUid: 'collection', request: { oauth2: {
    authorizationUrl: 'https://example.com/authorize', clientId: 'client', tokenSource: 'id_token', autoFetchToken: true
  } } });
  expect(result.credentials).toEqual(stored);
});

test('keeps stored credentials when a refresh omits the selected token and auto-fetch is off', async () => {
  const store = Oauth2Store.mock.instances[0];
  store.clearCredentialsForCollection.mockClear();
  const stored = { access_token: 'stored-access', refresh_token: 'stored-refresh' };
  store.getCredentialsForCollection.mockReturnValue(stored);
  const fetchToken = jest.fn().mockResolvedValue({ data: { access_token: 'new-access' } });
  makeAxiosInstance.mockReturnValue(fetchToken);
  const request = { oauth2: {
    accessTokenUrl: 'https://example.com/token', username: 'user', password: 'password',
    clientId: 'client', tokenSource: 'id_token', autoFetchToken: false, autoRefreshToken: true
  } };
  const result = await getOAuth2TokenUsingPasswordCredentials({
    collectionUid: 'collection', request, certsAndProxyConfigForTokenUrl: {}, certsAndProxyConfigForRefreshUrl: {}
  });
  expect(result.credentials).toEqual(stored);
  expect(fetchToken).toHaveBeenCalledTimes(1);
  expect(store.clearCredentialsForCollection).not.toHaveBeenCalled();
});

test('reports an incomplete refresh without publishing credentials to the manual caller', async () => {
  const store = Oauth2Store.mock.instances[0];
  store.updateCredentialsForCollection.mockClear();
  const stored = { refresh_token: 'stored-refresh', id_token: 'old-id', created_at: 123, expires_in: 60 };
  store.getCredentialsForCollection.mockReturnValue(stored);
  const fetchToken = jest.fn()
    .mockResolvedValueOnce({ data: { access_token: 'new-access', refresh_token: 'new-refresh' } })
    .mockResolvedValueOnce({ data: { id_token: 'new-id' } });
  makeAxiosInstance.mockReturnValue(fetchToken);
  const options = {
    collectionUid: 'collection', certsAndProxyConfig: {},
    requestCopy: { oauth2: { accessTokenUrl: 'https://example.com/token', clientId: 'client', tokenSource: 'id_token' } }
  };
  const result = await refreshOauth2Token(options);
  expect(result.credentials).toBeNull();
  expect(result.error).toMatch(/selected ID token/);
  expect(store.updateCredentialsForCollection).toHaveBeenCalledTimes(1);
  const cached = store.updateCredentialsForCollection.mock.calls[0][0].credentials;
  expect(cached).toEqual({ ...stored, refresh_token: 'new-refresh' });
  store.getCredentialsForCollection.mockReturnValue(cached);
  await refreshOauth2Token(options);
  expect(fetchToken.mock.calls[1][0].data).toContain('refresh_token=new-refresh');
});

test.each([
  ['replaced', { access_token: 'new-access', id_token: 'new-id', refresh_token: 'same-refresh' }],
  ['cleared', null]
])('ignores a late rotation when the cache was %s during refresh', async (_case, current) => {
  const store = Oauth2Store.mock.instances[0];
  store.updateCredentialsForCollection.mockClear();
  store.getCredentialsForCollection.mockReturnValue({ access_token: 'old-access', refresh_token: 'same-refresh' });
  makeAxiosInstance.mockReturnValue(jest.fn(async () => {
    store.getCredentialsForCollection.mockReturnValue(current);
    return { data: { refresh_token: 'late-refresh' } };
  }));
  const result = await refreshOauth2Token({
    collectionUid: 'collection', certsAndProxyConfig: {},
    requestCopy: { oauth2: { accessTokenUrl: 'https://example.com/token', clientId: 'client', tokenSource: 'id_token' } }
  });
  expect(result.error).toMatch(/selected ID token/);
  expect(store.updateCredentialsForCollection).not.toHaveBeenCalled();
});

test.each([
  ['expired', -60, true],
  ['valid', 3600, false]
])('uses the selected ID token to decide whether to refetch a %s stored token', async (_status, seconds, shouldRefetch) => {
  const exp = Math.floor(Date.now() / 1000) + seconds;
  const idToken = `header.${Buffer.from(JSON.stringify({ exp })).toString('base64url')}.signature`;
  Oauth2Store.mock.instances[0].getCredentialsForCollection.mockReturnValue({
    access_token: 'stored-access-token',
    id_token: idToken
  });
  const fetchToken = jest.fn().mockResolvedValue({
    data: { access_token: 'new-access-token', id_token: 'new-id-token' }
  });
  makeAxiosInstance.mockReturnValue(fetchToken);

  const result = await getOAuth2TokenUsingPasswordCredentials({
    collectionUid: 'collection',
    certsAndProxyConfigForTokenUrl: {},
    request: {
      oauth2: {
        accessTokenUrl: 'https://example.com/token',
        username: 'user',
        password: 'password',
        clientId: 'client',
        tokenSource: 'id_token',
        autoFetchToken: true
      }
    }
  });

  expect(result.credentials.id_token).toBe(shouldRefetch ? 'new-id-token' : idToken);
  expect(fetchToken).toHaveBeenCalledTimes(shouldRefetch ? 1 : 0);
});

test.each([
  ['missing', { access_token: 'refreshed-access' }, 2, 'new-id-token'],
  ['present', { access_token: 'refreshed-access', id_token: 'refreshed-id' }, 1, 'refreshed-id']
])('handles a refresh response with %s selected token', async (_case, refreshResponse, calls, expected) => {
  const exp = Math.floor(Date.now() / 1000) - 60;
  const idToken = `header.${Buffer.from(JSON.stringify({ exp })).toString('base64url')}.signature`;
  Oauth2Store.mock.instances[0].getCredentialsForCollection.mockReturnValue({
    access_token: 'stored-access', id_token: idToken, refresh_token: 'refresh'
  });
  const fetchToken = jest.fn()
    .mockResolvedValueOnce({ data: refreshResponse })
    .mockResolvedValueOnce({ data: { access_token: 'new-access', id_token: 'new-id-token' } });
  makeAxiosInstance.mockReturnValue(fetchToken);
  const result = await getOAuth2TokenUsingPasswordCredentials({
    collectionUid: 'collection', certsAndProxyConfigForTokenUrl: {}, certsAndProxyConfigForRefreshUrl: {},
    request: { oauth2: { accessTokenUrl: 'https://example.com/token', username: 'user', password: 'password',
      clientId: 'client', tokenSource: 'id_token', autoFetchToken: true, autoRefreshToken: true } }
  });
  expect(result.credentials.id_token).toBe(expected);
  expect(fetchToken).toHaveBeenCalledTimes(calls);
});
