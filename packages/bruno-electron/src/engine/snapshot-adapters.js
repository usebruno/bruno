/**
 * Adapters backed by plain data, for hosts without access to Electron or the
 * stores (load-test workers). The main process resolves the values first with
 * `snapshotSettings` and passes them in the RunSpec.
 */
const createSnapshotSettingsProvider = (snapshot) => ({
  getBrunoConfig: () => snapshot.brunoConfig || {},
  shouldVerifyTls: () => snapshot.verifyTls,
  shouldUseCustomCaCertificate: () => snapshot.useCustomCaCertificate,
  getCustomCaCertificateFilePath: () => snapshot.customCaCertificateFilePath,
  shouldKeepDefaultCaCertificates: () => snapshot.keepDefaultCaCertificates,
  getGlobalClientCertificates: () => snapshot.globalClientCertificates || [],
  getGlobalProxyConfig: () => snapshot.globalProxyConfig || {},
  getSystemProxy: async () => snapshot.systemProxy,
  isSslSessionCachingEnabled: () => snapshot.sslSessionCaching,
  getHttpVersion: () => snapshot.httpVersion,
  getRequestTimeout: () => snapshot.requestTimeout,
  shouldSendCookies: () => snapshot.sendCookies,
  shouldStoreCookies: () => snapshot.storeCookies,
  getAppVersion: () => snapshot.appVersion || ''
});

/**
 * OAuth2 tokens fetched by the main process before the run. A worker can't open
 * a login window, so a missing token is reported as a clear error.
 */
const createSnapshotOAuth2Provider = (tokensByKey = {}) => ({
  getToken: async ({ cacheKey }) => {
    const entry = tokensByKey[cacheKey];
    if (!entry) {
      throw new Error('OAuth2 token not available in this load run. Fetch the token once in the app, then start the run again.');
    }
    return entry;
  }
});

module.exports = {
  createSnapshotSettingsProvider,
  createSnapshotOAuth2Provider
};
