jest.mock('../../src/ipc/network/authorize-user-in-window', () => ({}));
jest.mock('../../src/ipc/network/authorize-user-in-system-browser', () => ({}));
jest.mock('../../src/store/preferences', () => ({}));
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
const { getOAuth2TokenUsingPasswordCredentials } = require('../../src/utils/oauth2');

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
