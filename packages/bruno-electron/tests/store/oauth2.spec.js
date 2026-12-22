jest.mock('electron-store', () => jest.fn(function () {
  this.get = jest.fn();
  this.set = jest.fn();
}));
jest.mock('../../src/utils/encryption', () => ({
  encryptStringSafe: jest.fn()
}));

const Oauth2Store = require('../../src/store/oauth2');
const { encryptStringSafe } = require('../../src/utils/encryption');

test('keeps the stored OAuth2 entry when encrypting its replacement fails', () => {
  const store = new Oauth2Store();
  const url = 'https://example.invalid/token';
  const existing = { url, credentialsId: 'credential', data: 'old-ciphertext' };
  store.store.get.mockReturnValue([{ collectionUid: 'collection', credentials: [existing] }]);
  encryptStringSafe.mockReturnValue({ success: false, value: '' });

  const result = store.updateCredentialsForCollection({
    collectionUid: 'collection', url, credentialsId: 'credential', credentials: { access_token: 'synthetic' }
  });

  expect(result).toBeUndefined();
  expect(store.store.set).not.toHaveBeenCalled();
});
