/**
 * Main-process implementations of the engine adapters.
 *
 * These are the only place the engine's inputs touch Electron and the
 * electron-store backed stores. Each adapter does exactly what the current
 * pipeline does inline, so a main-process engine behaves like today's.
 */
const { createMainSettingsProvider } = require('./main-settings');
const {
  getOAuth2TokenUsingAuthorizationCode,
  getOAuth2TokenUsingClientCredentials,
  getOAuth2TokenUsingImplicitGrant,
  getOAuth2TokenUsingPasswordCredentials
} = require('../utils/oauth2');

/**
 * Resolves every setting once into plain data, so a worker can run the engine
 * with the same values without access to the stores.
 */
const snapshotSettings = async (settings, collection) => ({
  brunoConfig: settings.getBrunoConfig(collection.uid, collection),
  verifyTls: settings.shouldVerifyTls(),
  useCustomCaCertificate: settings.shouldUseCustomCaCertificate(),
  customCaCertificateFilePath: settings.getCustomCaCertificateFilePath(),
  keepDefaultCaCertificates: settings.shouldKeepDefaultCaCertificates(),
  globalClientCertificates: settings.getGlobalClientCertificates(),
  globalProxyConfig: settings.getGlobalProxyConfig(),
  systemProxy: await settings.getSystemProxy(),
  sslSessionCaching: settings.isSslSessionCachingEnabled(),
  httpVersion: settings.getHttpVersion(),
  requestTimeout: settings.getRequestTimeout(),
  sendCookies: settings.shouldSendCookies(),
  storeCookies: settings.shouldStoreCookies(),
  appVersion: settings.getAppVersion()
});

const tokenFetchers = {
  authorization_code: getOAuth2TokenUsingAuthorizationCode,
  implicit: getOAuth2TokenUsingImplicitGrant,
  client_credentials: getOAuth2TokenUsingClientCredentials,
  password: getOAuth2TokenUsingPasswordCredentials
};

// Uses the app's token store, and may open a login window or the system browser.
const createMainOAuth2Provider = () => ({
  getToken: async ({ grantType, request, collectionUid, certsAndProxyConfigForTokenUrl, certsAndProxyConfigForRefreshUrl }) => {
    const fetchToken = tokenFetchers[grantType];
    if (!fetchToken) {
      throw new Error(`Unsupported OAuth2 grant type: ${grantType}`);
    }
    return fetchToken({ request, collectionUid, certsAndProxyConfigForTokenUrl, certsAndProxyConfigForRefreshUrl });
  }
});

module.exports = {
  createMainSettingsProvider,
  createMainOAuth2Provider,
  snapshotSettings
};
