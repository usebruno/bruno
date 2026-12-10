/**
 * The main-process settings provider for the request engine: reads app
 * preferences and stores at call time, exactly as the pipeline did inline.
 */
const { app } = require('electron');
const { preferencesUtil } = require('../store/preferences');
const { getBrunoConfig } = require('../store/bruno-config');
const { getCachedSystemProxy } = require('../store/system-proxy');

const createMainSettingsProvider = () => ({
  getBrunoConfig: (collectionUid, collection) => getBrunoConfig(collectionUid, collection),
  shouldVerifyTls: () => preferencesUtil.shouldVerifyTls(),
  shouldUseCustomCaCertificate: () => preferencesUtil.shouldUseCustomCaCertificate(),
  getCustomCaCertificateFilePath: () => preferencesUtil.getCustomCaCertificateFilePath(),
  shouldKeepDefaultCaCertificates: () => preferencesUtil.shouldKeepDefaultCaCertificates(),
  getGlobalClientCertificates: () => preferencesUtil.getGlobalClientCertificates(),
  getGlobalProxyConfig: () => preferencesUtil.getGlobalProxyConfig(),
  getSystemProxy: () => getCachedSystemProxy(),
  isSslSessionCachingEnabled: () => preferencesUtil.isSslSessionCachingEnabled(),
  getHttpVersion: () => preferencesUtil.getHttpVersion(),
  getRequestTimeout: () => preferencesUtil.getRequestTimeout(),
  shouldSendCookies: () => preferencesUtil.shouldSendCookies(),
  shouldStoreCookies: () => preferencesUtil.shouldStoreCookies(),
  getAppVersion: () => app?.getVersion?.() ?? ''
});

module.exports = { createMainSettingsProvider };
