const { createOpenAI } = require('@ai-sdk/openai');
const { createAnthropic } = require('@ai-sdk/anthropic');
const { fetchWithProxyAndCa } = require('../../utils/fetch-with-proxy-and-ca');
const {
  COPILOT_PROVIDER_ID,
  COPILOT_PROVIDER_LABEL,
  NO_TOKEN_MESSAGE: COPILOT_NO_TOKEN_MESSAGE,
  isCopilotModelId,
  copilotBrunoModelId,
  getCopilotCatalog,
  findCopilotModel,
  createCopilotSdk,
  createCopilotLanguageModel
} = require('./copilot');
const { createStatelessResponsesModel } = require('./stateless-responses');

const OPENAI_COMPATIBLE_PREFIX = 'openai-compatible:';

const API_FORMATS = ['chat-completions', 'responses'];

const isOpenAiCompatibleProviderId = (id) =>
  typeof id === 'string' && id.startsWith(OPENAI_COMPATIBLE_PREFIX);

const endpointIdFromProviderId = (providerId) =>
  isOpenAiCompatibleProviderId(providerId) ? providerId.slice(OPENAI_COMPATIBLE_PREFIX.length) : null;

const providerIdFromEndpointId = (endpointId) => `${OPENAI_COMPATIBLE_PREFIX}${endpointId}`;

const PROVIDERS = {
  openai: {
    id: 'openai',
    label: 'OpenAI',
    apiKeyPlaceholder: 'sk-...',
    apiKeyHelpUrl: 'https://platform.openai.com/api-keys',
    createSdk: ({ apiKey }) => createOpenAI({ apiKey, fetch: fetchWithProxyAndCa }),
    validateApiKey: ({ apiKey }) => fetchWithProxyAndCa('https://api.openai.com/v1/models', {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(10000)
    })
  },
  anthropic: {
    id: 'anthropic',
    label: 'Anthropic',
    apiKeyPlaceholder: 'sk-ant-...',
    apiKeyHelpUrl: 'https://console.anthropic.com/settings/keys',
    createSdk: ({ apiKey }) => createAnthropic({ apiKey, fetch: fetchWithProxyAndCa }),
    validateApiKey: ({ apiKey }) => fetchWithProxyAndCa('https://api.anthropic.com/v1/models', {
      headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
      signal: AbortSignal.timeout(10000)
    })
  }
};

/**
 * Static model catalog for built-in providers. User-defined custom models for
 * OpenAI-compatible endpoints are layered on top at lookup time.
 */
// `reasoning: true` marks models whose SDK path rejects temperature/stopSequences
// (OpenAI Responses API reasoning models) or accepts them only when thinking is
// off (Anthropic Claude 4+). Callers doing latency-critical work like
// autocomplete drop those params for reasoning models to silence warnings.
const MODEL_DEFINITIONS = {
  // OpenAI
  'gpt-4o-mini': { provider: 'openai', modelId: 'gpt-4o-mini', label: 'GPT-4o Mini' },
  'gpt-4o': { provider: 'openai', modelId: 'gpt-4o', label: 'GPT-4o' },
  'gpt-5': { provider: 'openai', modelId: 'gpt-5', label: 'GPT-5', reasoning: true },
  'gpt-5-mini': { provider: 'openai', modelId: 'gpt-5-mini', label: 'GPT-5 Mini', reasoning: true },
  // Anthropic
  'claude-opus-4-7': { provider: 'anthropic', modelId: 'claude-opus-4-7', label: 'Claude Opus 4.7', reasoning: true },
  'claude-sonnet-4-6': { provider: 'anthropic', modelId: 'claude-sonnet-4-6', label: 'Claude Sonnet 4.6', reasoning: true },
  'claude-haiku-4-5': { provider: 'anthropic', modelId: 'claude-haiku-4-5-20251001', label: 'Claude Haiku 4.5', reasoning: true }
};

const isReasoningModel = (modelId) =>
  Boolean(MODEL_DEFINITIONS[modelId]?.reasoning) || Boolean(findCopilotModel(modelId)?.reasoning);

const isOpenAiReasoningModel = (modelId) => {
  const def = MODEL_DEFINITIONS[modelId];
  return Boolean(def?.reasoning && def?.provider === 'openai');
};

const resolveMaxOutputTokens = (modelId, requested) => {
  if (MODEL_DEFINITIONS[modelId]) return requested;
  const copilotModel = findCopilotModel(modelId);
  if (copilotModel) {
    return copilotModel.maxOutputTokens > 0 ? Math.min(requested, copilotModel.maxOutputTokens) : requested;
  }
  return undefined;
};

// Cache SDK instances. Built-in keyed by `${providerId}:${apiKey}`; compat
// also folds baseURL in so editing the URL rebuilds the SDK.
const sdkCache = new Map();

// JSON-stringified tuple so values containing ":" (provider ids, URLs) can't
// collide and reuse an SDK configured for a different endpoint/key.
const sdkCacheKey = ({ providerId, apiKey, baseURL }) =>
  JSON.stringify([providerId, baseURL || '', apiKey]);

const getCompatEndpoint = (aiPreferences, endpointId) => {
  const list = Array.isArray(aiPreferences?.openaiCompatibleEndpoints)
    ? aiPreferences.openaiCompatibleEndpoints
    : [];
  return list.find((e) => e?.id === endpointId) || null;
};

const compatProviderEntry = (endpoint) => ({
  id: providerIdFromEndpointId(endpoint.id),
  label: endpoint.name || 'OpenAI-compatible',
  apiKeyPlaceholder: 'sk-...',
  apiKeyHelpUrl: null,
  isCustom: true,
  endpointId: endpoint.id,
  baseURL: endpoint.baseURL || ''
});

const copilotProviderEntry = () => ({
  id: COPILOT_PROVIDER_ID,
  label: COPILOT_PROVIDER_LABEL,
  isCustom: false
});

const getSdk = ({ providerId, apiKey, baseURL }) => {
  const isCompat = isOpenAiCompatibleProviderId(providerId);
  const effectiveKey = isCompat && !apiKey ? '' : apiKey;
  const key = sdkCacheKey({ providerId, apiKey: effectiveKey, baseURL });
  let sdk = sdkCache.get(key);
  if (sdk) return sdk;

  if (isCompat) {
    sdk = createOpenAI({ apiKey: effectiveKey, baseURL, fetch: fetchWithProxyAndCa });
  } else if (providerId === COPILOT_PROVIDER_ID) {
    sdk = createCopilotSdk({ token: apiKey, apiEndpoint: baseURL });
  } else {
    const provider = PROVIDERS[providerId];
    if (!provider) throw new Error(`Unknown AI provider: ${providerId}`);
    sdk = provider.createSdk({ apiKey });
  }

  sdkCache.set(key, sdk);
  return sdk;
};

const clearSdkCache = () => {
  sdkCache.clear();
};

const listProviders = (aiPreferences) => {
  const builtIn = Object.values(PROVIDERS).map((p) => ({
    id: p.id,
    label: p.label,
    apiKeyPlaceholder: p.apiKeyPlaceholder,
    apiKeyHelpUrl: p.apiKeyHelpUrl,
    isCustom: false
  }));

  const endpoints = Array.isArray(aiPreferences?.openaiCompatibleEndpoints)
    ? aiPreferences.openaiCompatibleEndpoints
    : [];

  return [...builtIn, copilotProviderEntry(), ...endpoints.map(compatProviderEntry)];
};

const copilotModelEntries = () => getCopilotCatalog().models.map((model) => ({
  id: copilotBrunoModelId(model.modelId),
  label: model.label,
  provider: COPILOT_PROVIDER_ID,
  isCustom: false,
  multiplier: model.multiplier
}));

const listModels = (aiPreferences) => {
  const builtIn = Object.entries(MODEL_DEFINITIONS).map(([id, def]) => ({
    id,
    label: def.label,
    provider: def.provider,
    isCustom: false
  }));

  const endpoints = Array.isArray(aiPreferences?.openaiCompatibleEndpoints)
    ? aiPreferences.openaiCompatibleEndpoints
    : [];

  const custom = [];
  for (const endpoint of endpoints) {
    if (!endpoint?.id || !Array.isArray(endpoint.models)) continue;
    for (const model of endpoint.models) {
      if (!model?.id || !model?.modelId) continue;
      custom.push({
        id: model.id,
        label: model.label || model.modelId,
        provider: providerIdFromEndpointId(endpoint.id),
        isCustom: true,
        apiFormat: model.apiFormat || 'chat-completions'
      });
    }
  }

  return [...builtIn, ...copilotModelEntries(), ...custom];
};

/** Resolve a Bruno model id (built-in, Copilot or custom) into its provider config. */
const resolveModelDefinition = (modelId, aiPreferences) => {
  if (MODEL_DEFINITIONS[modelId]) {
    const def = MODEL_DEFINITIONS[modelId];
    return {
      providerId: def.provider,
      sdkModelId: def.modelId,
      label: def.label,
      baseURL: null
    };
  }

  if (isCopilotModelId(modelId)) {
    const copilotModel = findCopilotModel(modelId);
    if (!copilotModel) return null;
    return {
      providerId: COPILOT_PROVIDER_ID,
      sdkModelId: copilotModel.modelId,
      label: copilotModel.label,
      baseURL: getCopilotCatalog().apiEndpoint,
      apiFormat: copilotModel.apiFormat
    };
  }

  const endpoints = Array.isArray(aiPreferences?.openaiCompatibleEndpoints)
    ? aiPreferences.openaiCompatibleEndpoints
    : [];
  for (const endpoint of endpoints) {
    if (!endpoint?.id || !Array.isArray(endpoint.models)) continue;
    const match = endpoint.models.find((m) => m?.id === modelId);
    if (match) {
      return {
        providerId: providerIdFromEndpointId(endpoint.id),
        sdkModelId: match.modelId,
        label: match.label || match.modelId,
        baseURL: endpoint.baseURL || '',
        apiFormat: match.apiFormat || 'chat-completions'
      };
    }
  }
  return null;
};

const providerLabel = (providerId, aiPreferences) => {
  if (PROVIDERS[providerId]) return PROVIDERS[providerId].label;
  if (providerId === COPILOT_PROVIDER_ID) return COPILOT_PROVIDER_LABEL;
  const endpointId = endpointIdFromProviderId(providerId);
  if (endpointId) {
    const endpoint = getCompatEndpoint(aiPreferences, endpointId);
    if (endpoint) return endpoint.name || 'OpenAI-compatible';
  }
  return providerId;
};

/**
 * Resolve a Bruno model id to a vercel-ai SDK model instance.
 * Throws if the provider isn't configured (no key) or the model is unknown.
 */
const getModel = (modelId, { aiPreferences, getApiKey, apiFormatOverride }) => {
  const def = resolveModelDefinition(modelId, aiPreferences);
  if (!def) throw new Error(`Unknown model: ${modelId}`);

  const providerConfig = aiPreferences?.providers?.[def.providerId];
  if (!providerConfig?.enabled) {
    throw new Error(`${providerLabel(def.providerId, aiPreferences)} is not enabled. Enable it in Preferences > AI.`);
  }

  const isCompat = isOpenAiCompatibleProviderId(def.providerId);
  const isCopilot = def.providerId === COPILOT_PROVIDER_ID;
  const apiKey = getApiKey(def.providerId);
  if (!apiKey && isCopilot) {
    throw new Error(COPILOT_NO_TOKEN_MESSAGE);
  }
  if (!apiKey && !isCompat) {
    throw new Error(`${providerLabel(def.providerId, aiPreferences)} API key is not configured. Add it in Preferences > AI.`);
  }

  if (isCompat && !def.baseURL) {
    throw new Error(`${providerLabel(def.providerId, aiPreferences)} is missing a Base URL. Set one in Preferences > AI.`);
  }
  if (isCopilot && !def.baseURL) {
    throw new Error('GitHub Copilot models are still loading. Refresh models in Preferences > AI.');
  }

  const sdk = getSdk({ providerId: def.providerId, apiKey, baseURL: def.baseURL });

  if (isCopilot) return createCopilotLanguageModel(sdk, { modelId: def.sdkModelId, apiFormat: def.apiFormat });

  // Built-in providers keep the SDK default; only custom (OpenAI-compatible)
  // endpoints let the user pick between Chat Completions and the Responses API.
  if (!isCompat) return sdk(def.sdkModelId);

  const format = apiFormatOverride || def.apiFormat;
  if (!API_FORMATS.includes(format)) {
    throw new Error(`Unsupported API format "${format}"`);
  }
  if (format === 'responses') return createStatelessResponsesModel(sdk.responses(def.sdkModelId));
  return sdk.chat(def.sdkModelId);
};

/**
 * List models that are usable right now (provider enabled + key configured + model not disabled).
 */
const getAvailableModels = ({ aiPreferences, hasApiKey }) => {
  const out = [];
  for (const model of listModels(aiPreferences)) {
    const providerConfig = aiPreferences?.providers?.[model.provider];
    if (!providerConfig?.enabled) continue;
    const isCompat = isOpenAiCompatibleProviderId(model.provider);
    if (!isCompat && !hasApiKey(model.provider)) continue;

    const modelConfig = aiPreferences?.models?.[model.id];
    if (modelConfig?.enabled === false) continue;

    if (isCompat) {
      const endpointId = endpointIdFromProviderId(model.provider);
      const endpoint = getCompatEndpoint(aiPreferences, endpointId);
      if (!endpoint?.baseURL) continue;
    }

    out.push({
      id: model.id,
      label: model.label,
      provider: model.provider,
      multiplier: model.multiplier,
      apiFormat: model.apiFormat
    });
  }
  return out;
};

const isKnownProviderId = (providerId, aiPreferences) => {
  if (PROVIDERS[providerId] || providerId === COPILOT_PROVIDER_ID) return true;
  const endpointId = endpointIdFromProviderId(providerId);
  if (!endpointId) return false;
  return Boolean(getCompatEndpoint(aiPreferences, endpointId));
};

const validateApiKeyForProvider = async ({ providerId, apiKey, aiPreferences }) => {
  if (PROVIDERS[providerId]) {
    return PROVIDERS[providerId].validateApiKey({ apiKey });
  }
  const endpointId = endpointIdFromProviderId(providerId);
  const endpoint = endpointId ? getCompatEndpoint(aiPreferences, endpointId) : null;
  if (!endpoint?.baseURL) {
    throw new Error('Endpoint Base URL is not configured');
  }
  const url = `${endpoint.baseURL.replace(/\/$/, '')}/models`;
  return fetchWithProxyAndCa(url, {
    headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : {},
    signal: AbortSignal.timeout(10000)
  });
};

module.exports = {
  PROVIDERS,
  MODEL_DEFINITIONS,
  OPENAI_COMPATIBLE_PREFIX,
  API_FORMATS,
  listProviders,
  listModels,
  getModel,
  getAvailableModels,
  clearSdkCache,
  isOpenAiCompatibleProviderId,
  endpointIdFromProviderId,
  providerIdFromEndpointId,
  getCompatEndpoint,
  isKnownProviderId,
  isReasoningModel,
  isOpenAiReasoningModel,
  resolveMaxOutputTokens,
  validateApiKeyForProvider,
  providerLabel
};
