const path = require('node:path');
const Yup = require('yup');
const Store = require('electron-store');
const { get, isPlainObject, merge, uniqBy } = require('lodash');
const { HttpVersionMode, isHttpVersionMode, DEFAULT_MAX_PREVIEW_SIZE_MB, MAX_PREVIEW_SIZE_LIMIT_MB } = require('@usebruno/common');
const { toPathKey } = require('../utils/path-keys');

/**
 * The preferences are stored in the electron store 'preferences.json'.
 * The electron process uses this module to get the preferences.
 *
 */

const MAX_SEARCH_FOLDERS = 200;

const defaultPreferences = {
  request: {
    sslVerification: true,
    httpVersion: HttpVersionMode.Http1,
    customCaCertificate: {
      enabled: false,
      filePath: null
    },
    keepDefaultCaCertificates: {
      enabled: true
    },
    storeCookies: true,
    sendCookies: true,
    timeout: 0,
    oauth2: {
      useSystemBrowser: false
    },
    clientCertificates: {
      certs: []
    }
  },
  font: {
    codeFont: 'default',
    codeFontSize: 13
  },
  proxy: {
    source: 'inherit',
    pac: { source: '' },
    config: {
      protocol: 'http',
      hostname: '',
      port: null,
      auth: {
        username: '',
        password: ''
      },
      bypassProxy: '',
      targetProtocols: ['http', 'https']
    }
  },
  layout: {
    responsePaneOrientation: 'horizontal'
  },
  mockServer: {
    mode: 'isolated',
    instances: []
  },
  beta: {
    'openapi-sync': false
  },
  onboarding: {
    hasLaunchedBefore: false,
    hasSeenWelcomeModal: true,
    lastSeenVersion: null
  },
  general: {
    defaultLocation: '',
    defaultWorkspacePath: ''
  },
  openCollection: {
    searchFolders: [],
    searchWholeComputer: false
  },
  autoSave: {
    enabled: false,
    interval: 1000
  },
  display: {
    zoomPercentage: 100
  },
  cache: {
    sslSession: {
      enabled: false
    },
    file: {
      enabled: false
    }
  },
  ai: {
    enabled: false,
    providers: {
      'openai': { enabled: false },
      'anthropic': { enabled: false },
      'github-copilot': { enabled: false }
    },
    models: {},
    defaultModel: '',
    openaiCompatibleEndpoints: [],
    autocomplete: {
      enabled: true,
      model: '',
      triggerMode: 'debounced'
    },
    security: {
      redactHeaders: true,
      redactBody: true,
      redactVariables: true,
      redactResponse: true,
      customRedactedHeaders: [],
      customRedactedVariables: []
    }
  },
  response: {
    maxPreviewSizeMB: DEFAULT_MAX_PREVIEW_SIZE_MB
  }
};

const preferencesSchema = Yup.object().shape({
  request: Yup.object().shape({
    sslVerification: Yup.boolean(),
    httpVersion: Yup.string(),
    customCaCertificate: Yup.object({
      enabled: Yup.boolean(),
      filePath: Yup.string().nullable()
    }),
    keepDefaultCaCertificates: Yup.object({
      enabled: Yup.boolean()
    }),
    storeCookies: Yup.boolean(),
    sendCookies: Yup.boolean(),
    timeout: Yup.number(),
    oauth2: Yup.object({
      useSystemBrowser: Yup.boolean()
    }),
    clientCertificates: Yup.object({
      certs: Yup.array().of(
        Yup.object({
          domain: Yup.string().max(1024),
          type: Yup.string().oneOf(['cert', 'pfx']),
          certFilePath: Yup.string().nullable(),
          keyFilePath: Yup.string().nullable(),
          pfxFilePath: Yup.string().nullable(),
          passphrase: Yup.string().nullable(),
          disabled: Yup.boolean()
        })
      )
    }).optional()
  }),
  font: Yup.object().shape({
    codeFont: Yup.string().nullable(),
    codeFontSize: Yup.number().min(1).max(32).nullable()
  }),
  proxy: Yup.object({
    disabled: Yup.boolean().optional(),
    source: Yup.string().oneOf(['manual', 'pac', 'inherit']).required(),
    pac: Yup.object({
      source: Yup.string().optional().max(2048).nullable()
    }).optional(),
    config: Yup.object({
      protocol: Yup.string().oneOf(['http', 'https', 'socks4', 'socks5']),
      hostname: Yup.string().max(1024),
      port: Yup.number().min(1).max(65535).nullable(),
      auth: Yup.object({
        disabled: Yup.boolean().optional(),
        username: Yup.string().max(1024),
        password: Yup.string().max(1024)
      }).optional(),
      bypassProxy: Yup.string().optional().max(1024),
      targetProtocols: Yup.array().of(Yup.string().oneOf(['http', 'https'])).min(1).optional()
    }).required()
  }),
  layout: Yup.object({
    responsePaneOrientation: Yup.string().oneOf(['horizontal', 'vertical'])
  }),
  mockServer: Yup.object({
    instances: Yup.array().of(Yup.object({
      uid: Yup.string().required(),
      name: Yup.string().required(),
      sourceType: Yup.string().oneOf(['collection', 'spec', 'manual']).required(),
      collectionUid: Yup.string().nullable(),
      specUid: Yup.string().nullable(),
      specPath: Yup.string().nullable(),
      specName: Yup.string().nullable(),
      port: Yup.number().min(1).max(65535).required(),
      globalDelay: Yup.number().min(0).required(),
      workspaceUid: Yup.string().required()
    })).optional()
  }),
  beta: Yup.object({
    'openapi-sync': Yup.boolean()
  }),
  onboarding: Yup.object({
    hasLaunchedBefore: Yup.boolean(),
    hasSeenWelcomeModal: Yup.boolean(),
    lastSeenVersion: Yup.string().nullable()
  }),
  general: Yup.object({
    defaultLocation: Yup.string().max(1024).nullable(),
    defaultWorkspacePath: Yup.string().max(1024).nullable()
  }),
  openCollection: Yup.object({
    searchFolders: Yup.array().of(Yup.string().max(1024)).max(MAX_SEARCH_FOLDERS),
    searchWholeComputer: Yup.boolean()
  }),
  autoSave: Yup.object({
    enabled: Yup.boolean(),
    interval: Yup.number().min(100)
  }),
  display: Yup.object({
    zoomPercentage: Yup.number().min(50).max(150)
  }),
  cache: Yup.object({
    sslSession: Yup.object({
      enabled: Yup.boolean()
    }),
    file: Yup.object({
      enabled: Yup.boolean()
    })
  }).optional(),
  ai: Yup.object({
    enabled: Yup.boolean(),
    providers: Yup.object().optional(),
    models: Yup.object().optional(),
    defaultModel: Yup.string().max(200).nullable(),
    openaiCompatibleEndpoints: Yup.array().of(
      Yup.object({
        id: Yup.string().required(),
        name: Yup.string().max(120).nullable(),
        baseURL: Yup.string().max(2048).nullable(),
        models: Yup.array().of(
          Yup.object({
            id: Yup.string().required(),
            label: Yup.string().max(120).nullable(),
            modelId: Yup.string().max(200).nullable(),
            apiFormat: Yup.string().oneOf(['chat-completions', 'responses']).nullable()
          })
        )
      })
    ).optional(),
    autocomplete: Yup.object({
      enabled: Yup.boolean(),
      model: Yup.string().max(200).nullable(),
      triggerMode: Yup.string().oneOf(['aggressive', 'debounced', 'manual']).nullable()
    }).optional(),
    security: Yup.object({
      redactHeaders: Yup.boolean(),
      redactBody: Yup.boolean(),
      redactVariables: Yup.boolean(),
      redactResponse: Yup.boolean(),
      customRedactedHeaders: Yup.array().of(Yup.string().max(200)).max(200),
      customRedactedVariables: Yup.array().of(Yup.string().max(200)).max(200)
    }).optional()
  }).optional()
});

const isSearchFolderPath = (value) => typeof value === 'string' && value.length <= 1024 && path.isAbsolute(value);

const cleanSearchFolders = (folders) => {
  const resolvedFolders = folders.filter(isSearchFolderPath).map((folder) => path.resolve(folder));
  return uniqBy(resolvedFolders, toPathKey).slice(0, MAX_SEARCH_FOLDERS);
};

const cleanSearchSettings = (preferences) => {
  const openCollection = isPlainObject(preferences.openCollection) ? preferences.openCollection : {};
  const { searchFolders, searchWholeComputer } = openCollection;
  return {
    ...preferences,
    openCollection: {
      ...openCollection,
      searchFolders: Array.isArray(searchFolders) ? cleanSearchFolders(searchFolders) : [],
      searchWholeComputer: searchWholeComputer === true
    }
  };
};

class PreferencesStore {
  constructor() {
    this.store = new Store({
      name: 'preferences',
      clearInvalidConfig: true
    });
  }

  getPreferences() {
    const preferences = this.store.get('preferences', {});

    // Handle existing users without proxy settings
    // They should get disabled proxy by default, not inherit from system
    // New users (empty preferences) will get defaultPreferences.proxy via merge
    if (Object.keys(preferences).length > 0 && !preferences.proxy) {
      preferences.proxy = {
        source: 'manual',
        disabled: true,
        config: {
          protocol: 'http',
          hostname: '',
          port: null,
          auth: {
            username: '',
            password: ''
          },
          bypassProxy: '',
          targetProtocols: ['http', 'https']
        }
      };
    }

    if (preferences?.proxy) {
      const proxy = preferences.proxy || {};

      // Check if this is an old format that needs migration
      const hasOldFormat = proxy.hasOwnProperty('enabled') || proxy.hasOwnProperty('mode');

      if (hasOldFormat) {
        const newProxy = {
          source: 'inherit',
          pac: { source: '' },
          config: {
            protocol: proxy.protocol || 'http',
            hostname: proxy.hostname || '',
            port: proxy.port || null,
            auth: {
              username: get(proxy, 'auth.username', ''),
              password: get(proxy, 'auth.password', '')
            },
            bypassProxy: proxy.bypassProxy || '',
            targetProtocols: Array.isArray(proxy.targetProtocols) ? proxy.targetProtocols.filter((p) => p === 'http' || p === 'https') : ['http', 'https']
          }
        };

        // Handle old format 1: enabled (boolean)
        if (proxy.hasOwnProperty('enabled') && typeof proxy.enabled === 'boolean') {
          newProxy.source = 'manual';
          newProxy.disabled = !proxy.enabled;
        } else if (proxy.hasOwnProperty('mode')) {
          // Handle old format 2: mode ('off' | 'on' | 'system')
          if (proxy.mode === 'off') {
            newProxy.source = 'manual';
            newProxy.disabled = true;
          } else if (proxy.mode === 'on') {
            newProxy.source = 'manual';
          } else if (proxy.mode === 'system') {
            newProxy.source = 'inherit';
          }
        }

        // Migrate auth.enabled to auth.disabled
        if (get(proxy, 'auth.enabled') === false) {
          newProxy.config.auth.disabled = true;
        }

        // Omit disabled: false at top level (optional field)
        if (newProxy.disabled === false) {
          delete newProxy.disabled;
        }
        // Omit auth.disabled: false (optional field)
        if (newProxy.config.auth.disabled === false) {
          delete newProxy.config.auth.disabled;
        }

        preferences.proxy = newProxy;
        this.store.set('preferences', preferences);
      }

      // Migrate intermediate format: inherit boolean → source string
      if (!hasOldFormat && proxy.hasOwnProperty('inherit')) {
        if (proxy.inherit === true) {
          preferences.proxy.source = 'inherit';
        } else if (!proxy.source) {
          preferences.proxy.source = 'manual';
        }
        delete preferences.proxy.inherit;
        this.store.set('preferences', preferences);
      }
    }

    // Migrate font size from 14px to 13px for existing users
    // Only migrate once if codeFont is 'default' (or not set) and codeFontSize is 14
    // This ensures the migration only happens once and doesn't override user's explicit choices
    // If user explicitly sets it to 14px after migration, it won't be migrated again
    const fontSizeMigrated = get(preferences, '_migrations.codeFontSize14to13', false);
    if (!fontSizeMigrated) {
      const codeFont = get(preferences, 'font.codeFont', 'default');
      const codeFontSize = get(preferences, 'font.codeFontSize');

      // Only migrate if it's the old default combination (codeFont is default and size is 14)
      if (codeFont === 'default' && codeFontSize === 14) {
        preferences.font.codeFontSize = 13;
        // Mark migration as complete
        if (!preferences._migrations) {
          preferences._migrations = {};
        }
        preferences._migrations.codeFontSize14to13 = true;
        // Save the migrated preferences back to the store
        this.store.set('preferences', preferences);
      }
    }

    // Migrate from defaultCollectionLocation to defaultLocation
    if (preferences.general?.defaultCollectionLocation !== undefined
      && preferences.general?.defaultLocation === undefined) {
      preferences.general.defaultLocation = preferences.general.defaultCollectionLocation;
      delete preferences.general.defaultCollectionLocation;
      this.store.set('preferences', preferences);
    }

    const endpoints = get(preferences, 'ai.openaiCompatibleEndpoints');
    if (Array.isArray(endpoints)) {
      let mutated = false;
      for (const endpoint of endpoints) {
        if (!endpoint || !Array.isArray(endpoint.models)) continue;
        for (const model of endpoint.models) {
          if (model && !model.apiFormat) {
            model.apiFormat = 'chat-completions';
            mutated = true;
          }
        }
      }
      if (mutated) {
        this.store.set('preferences', preferences);
      }
    }

    const merged = merge({}, defaultPreferences, preferences);
    const savedTargetProtocols = get(preferences, 'proxy.config.targetProtocols');
    if (Array.isArray(savedTargetProtocols)) {
      merged.proxy.config.targetProtocols = savedTargetProtocols.filter((protocol) => protocol === 'http' || protocol === 'https');
    }
    const maxPreviewSizeMB = Number(merged.response.maxPreviewSizeMB);
    merged.response.maxPreviewSizeMB = Number.isFinite(maxPreviewSizeMB) && maxPreviewSizeMB > 0
      ? Math.min(maxPreviewSizeMB, MAX_PREVIEW_SIZE_LIMIT_MB)
      : DEFAULT_MAX_PREVIEW_SIZE_MB;
    return cleanSearchSettings(merged);
  }

  savePreferences(newPreferences) {
    return this.store.set('preferences', newPreferences);
  }

  hasSavedPreferences() {
    return Object.keys(this.store.get('preferences', {})).length > 0;
  }

  saveOpenCollectionSetting(key, value) {
    return this.store.set(`preferences.openCollection.${key}`, value);
  }
}

const preferencesStore = new PreferencesStore();

const getPreferences = () => {
  return preferencesStore.getPreferences();
};

const savePreferences = async (newPreferences) => {
  return new Promise((resolve, reject) => {
    preferencesSchema
      .validate(newPreferences, { abortEarly: true })
      .then((validatedPreferences) => {
        preferencesStore.savePreferences(validatedPreferences);
        resolve();
      })
      .catch((error) => {
        reject(error);
      });
  });
};

const preferencesUtil = {
  // An unknown stored value (e.g. from a newer version) is used as HTTP/1.1, which is also what the Preferences UI shows.
  getHttpVersion: () => {
    const httpVersion = get(getPreferences(), 'request.httpVersion');
    return isHttpVersionMode(httpVersion) ? httpVersion : HttpVersionMode.Http1;
  },
  shouldVerifyTls: () => {
    return get(getPreferences(), 'request.sslVerification', true);
  },
  shouldUseCustomCaCertificate: () => {
    return get(getPreferences(), 'request.customCaCertificate.enabled', false);
  },
  shouldKeepDefaultCaCertificates: () => {
    return get(getPreferences(), 'request.keepDefaultCaCertificates.enabled', true);
  },
  getCustomCaCertificateFilePath: () => {
    return get(getPreferences(), 'request.customCaCertificate.filePath', null);
  },
  getRequestTimeout: () => {
    return get(getPreferences(), 'request.timeout', 0);
  },
  getGlobalProxyConfig: () => {
    return get(getPreferences(), 'proxy', defaultPreferences.proxy);
  },
  shouldStoreCookies: () => {
    return get(getPreferences(), 'request.storeCookies', true);
  },
  shouldSendCookies: () => {
    return get(getPreferences(), 'request.sendCookies', true);
  },
  shouldUseSystemBrowser: () => {
    return get(getPreferences(), 'request.oauth2.useSystemBrowser', false);
  },
  getResponsePaneOrientation: () => {
    return get(getPreferences(), 'layout.responsePaneOrientation', 'horizontal');
  },
  isBetaFeatureEnabled: (featureName) => {
    return get(getPreferences(), `beta.${featureName}`, false);
  },
  getZoomPercentage: () => {
    return get(getPreferences(), 'display.zoomPercentage', 100);
  },
  isSslSessionCachingEnabled: () => {
    return get(getPreferences(), 'cache.sslSession.enabled', false);
  },
  isFileCacheEnabled: () => {
    return get(getPreferences(), 'cache.file.enabled', false);
  },
  hasLaunchedBefore: () => {
    return get(getPreferences(), 'onboarding.hasLaunchedBefore', false);
  },
  getGlobalClientCertificates: () => {
    return get(getPreferences(), 'request.clientCertificates.certs', []);
  },
  markAsLaunched: async () => {
    const preferences = getPreferences();
    preferences.onboarding.hasLaunchedBefore = true;

    try {
      await savePreferences(preferences);
    } catch (err) {
      console.error('Failed to save preferences in markAsLaunched:', err);
    }
  }
};

// Writes only this key: savePreferences validates and rewrites every preference, so an unrelated saved
// value that no longer fits the schema would block it. The callers check the value against the schema's rules.
const saveOpenCollectionSetting = async (key, value) => {
  if (preferencesStore.hasSavedPreferences()) {
    preferencesStore.saveOpenCollectionSetting(key, value);
    return;
  }
  const preferences = getPreferences();
  await savePreferences({ ...preferences, openCollection: { ...preferences.openCollection, [key]: value } });
};

const saveSearchFolders = async (folders) => {
  if (!Array.isArray(folders) || folders.length > MAX_SEARCH_FOLDERS || !folders.every(isSearchFolderPath)) {
    throw new Error(`Search folders must be a list of up to ${MAX_SEARCH_FOLDERS} absolute folder paths`);
  }
  await saveOpenCollectionSetting('searchFolders', cleanSearchFolders(folders));
};

const saveSearchWholeComputer = async (enabled) => {
  if (typeof enabled !== 'boolean') {
    throw new Error('The whole computer search setting must be true or false');
  }
  await saveOpenCollectionSetting('searchWholeComputer', enabled);
};

module.exports = {
  getPreferences,
  savePreferences,
  saveSearchFolders,
  saveSearchWholeComputer,
  preferencesUtil
};
