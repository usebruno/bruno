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
const { getOAuth2TokenUsingPasswordCredentials, getOAuth2TokenUsingImplicitGrant, refreshOauth2Token } = require('../../src/utils/oauth2');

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
  store.getCredentialsForCollection.mockReturnValue({ refresh_token: 'stored-refresh' });
  makeAxiosInstance.mockReturnValue(jest.fn().mockResolvedValue({
    data: { access_token: 'new-access', refresh_token: 'new-refresh' }
  }));
  const result = await refreshOauth2Token({
    collectionUid: 'collection', certsAndProxyConfig: {},
    requestCopy: { oauth2: { accessTokenUrl: 'https://example.com/token', clientId: 'client', tokenSource: 'id_token' } }
  });
  expect(result.credentials).toBeNull();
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
