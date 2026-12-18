const { createOpenAI } = require('@ai-sdk/openai');
const {
  getModel,
  clearSdkCache
} = require('./providers');

jest.mock('@ai-sdk/openai', () => ({
  createOpenAI: jest.fn()
}));

jest.mock('@ai-sdk/anthropic', () => ({
  createAnthropic: jest.fn()
}));

jest.mock('electron', () => ({
  app: { getVersion: () => '0.0.0' },
  ipcMain: { handle: jest.fn(), on: jest.fn() }
}));

const mockCopilotSession = {
  apiEndpoint: 'https://api.githubcopilot.com',
  models: [
    { modelId: 'claude-like', label: 'Claude-like', multiplier: 1, apiFormat: 'chat-completions' },
    { modelId: 'gpt-responses-only', label: 'GPT Responses-only', multiplier: 1, apiFormat: 'responses' },
    { modelId: 'stale-entry', label: 'Stale entry', multiplier: 1 }
  ]
};

jest.mock('../../store/ai-copilot', () => ({
  aiCopilotStore: { getSession: () => mockCopilotSession, getAuthSource: () => null }
}));

jest.mock('../../utils/fetch-with-proxy-and-ca', () => ({
  fetchWithProxyAndCa: jest.fn()
}));

jest.mock('../../store/ai-keys', () => ({
  aiKeyStore: { getKey: () => null }
}));

/** A callable sdk mock that also exposes .chat / .responses, like the real vercel-ai sdk. */
const makeMockSdk = () => {
  const sdk = jest.fn((modelId) => ({ via: 'default', modelId }));
  sdk.chat = jest.fn((modelId) => ({ via: 'chat', modelId }));
  sdk.responses = jest.fn((modelId) => ({ via: 'responses', modelId }));
  return sdk;
};

describe('ipc/ai/providers', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    clearSdkCache();
  });

  describe('getModel — built-in providers', () => {
    const aiPreferences = {
      providers: {
        openai: { enabled: true }
      }
    };
    const getApiKey = () => 'sk-test-key';

    it('calls the sdk directly (SDK default), ignoring apiFormatOverride', () => {
      const sdk = makeMockSdk();
      createOpenAI.mockReturnValue(sdk);

      const result = getModel('gpt-4o', { aiPreferences, getApiKey, apiFormatOverride: 'responses' });

      expect(sdk).toHaveBeenCalledWith('gpt-4o');
      expect(sdk.chat).not.toHaveBeenCalled();
      expect(sdk.responses).not.toHaveBeenCalled();
      expect(result).toEqual({ via: 'default', modelId: 'gpt-4o' });
    });

    it('calls the sdk directly when no apiFormatOverride is given', () => {
      const sdk = makeMockSdk();
      createOpenAI.mockReturnValue(sdk);

      getModel('gpt-4o', { aiPreferences, getApiKey });

      expect(sdk).toHaveBeenCalledWith('gpt-4o');
      expect(sdk.chat).not.toHaveBeenCalled();
      expect(sdk.responses).not.toHaveBeenCalled();
    });

    it('throws when model is unknown', () => {
      expect(() => {
        getModel('unknown-model', { aiPreferences, getApiKey });
      }).toThrow(/Unknown model/);
    });

    it('throws when provider is not enabled', () => {
      const disabledPreferences = { providers: { openai: { enabled: false } } };

      expect(() => {
        getModel('gpt-4o', { aiPreferences: disabledPreferences, getApiKey });
      }).toThrow(/is not enabled/);
    });

    it('throws when API key is not configured', () => {
      expect(() => {
        getModel('gpt-4o', { aiPreferences, getApiKey: () => null });
      }).toThrow(/API key is not configured/);
    });
  });

  describe('getModel — custom (OpenAI-compatible) endpoints', () => {
    const compatPreferences = {
      providers: {
        'openai-compatible:local': { enabled: true }
      },
      openaiCompatibleEndpoints: [
        {
          id: 'local',
          name: 'Local',
          baseURL: 'http://localhost:1234/v1',
          models: [
            { id: 'custom-chat', modelId: 'llama3', label: 'Llama 3', apiFormat: 'chat-completions' },
            { id: 'custom-responses', modelId: 'llama3', label: 'Llama 3', apiFormat: 'responses' },
            { id: 'custom-unset', modelId: 'llama3', label: 'Llama 3' }
          ]
        }
      ]
    };
    const getApiKey = () => null;

    it('uses Chat Completions when the model apiFormat is "chat-completions"', () => {
      const sdk = makeMockSdk();
      createOpenAI.mockReturnValue(sdk);

      const result = getModel('custom-chat', { aiPreferences: compatPreferences, getApiKey });

      expect(sdk.chat).toHaveBeenCalledWith('llama3');
      expect(sdk.responses).not.toHaveBeenCalled();
      expect(sdk).not.toHaveBeenCalled();
      expect(result).toEqual({ via: 'chat', modelId: 'llama3' });
    });

    it('uses the Responses API when the model apiFormat is "responses", sending every turn inline', async () => {
      const calls = [];
      const sdk = makeMockSdk();
      sdk.responses = jest.fn((modelId) => ({
        specificationVersion: 'v3',
        provider: 'openai.responses',
        modelId,
        supportedUrls: {},
        doGenerate: async (options) => {
          calls.push(options);
          return { content: [], finishReason: 'stop', usage: {}, warnings: [] };
        }
      }));
      createOpenAI.mockReturnValue(sdk);

      const result = getModel('custom-responses', { aiPreferences: compatPreferences, getApiKey });
      await result.doGenerate({ prompt: [], providerOptions: { openai: { reasoningEffort: 'low' } } });

      expect(sdk.responses).toHaveBeenCalledWith('llama3');
      expect(sdk.chat).not.toHaveBeenCalled();
      expect(result.modelId).toBe('llama3');
      expect(calls[0].providerOptions.openai).toEqual({ reasoningEffort: 'low', store: false });
    });

    it('defaults to Chat Completions when the model has no stored apiFormat', () => {
      const sdk = makeMockSdk();
      createOpenAI.mockReturnValue(sdk);

      getModel('custom-unset', { aiPreferences: compatPreferences, getApiKey });

      expect(sdk.chat).toHaveBeenCalledWith('llama3');
      expect(sdk.responses).not.toHaveBeenCalled();
    });

    it('lets apiFormatOverride override the stored apiFormat', () => {
      const sdk = makeMockSdk();
      createOpenAI.mockReturnValue(sdk);

      getModel('custom-chat', { aiPreferences: compatPreferences, getApiKey, apiFormatOverride: 'responses' });

      expect(sdk.responses).toHaveBeenCalledWith('llama3');
      expect(sdk.chat).not.toHaveBeenCalled();
    });

    it('throws on an unsupported API format', () => {
      const sdk = makeMockSdk();
      createOpenAI.mockReturnValue(sdk);
      const invalidFormatPreferences = {
        ...compatPreferences,
        openaiCompatibleEndpoints: [
          {
            ...compatPreferences.openaiCompatibleEndpoints[0],
            models: [{ id: 'custom-invalid', modelId: 'llama3', apiFormat: 'respones' }]
          }
        ]
      };

      expect(() => {
        getModel('custom-chat', { aiPreferences: compatPreferences, getApiKey, apiFormatOverride: 'respones' });
      }).toThrow('Unsupported API format "respones"');
      expect(() => {
        getModel('custom-invalid', { aiPreferences: invalidFormatPreferences, getApiKey });
      }).toThrow('Unsupported API format "respones"');
      expect(sdk.chat).not.toHaveBeenCalled();
      expect(sdk.responses).not.toHaveBeenCalled();
    });

    it('throws when the endpoint is missing a Base URL', () => {
      const noBaseUrlPreferences = {
        providers: { 'openai-compatible:local': { enabled: true } },
        openaiCompatibleEndpoints: [
          { id: 'local', name: 'Local', baseURL: '', models: [{ id: 'custom-chat', modelId: 'llama3' }] }
        ]
      };

      expect(() => {
        getModel('custom-chat', { aiPreferences: noBaseUrlPreferences, getApiKey });
      }).toThrow(/missing a Base URL/);
    });
  });

  describe('getModel — GitHub Copilot', () => {
    const copilotPreferences = { providers: { 'github-copilot': { enabled: true } } };
    const getApiKey = () => 'gho_test';

    it('uses Chat Completions for models that offer it', () => {
      const sdk = makeMockSdk();
      createOpenAI.mockReturnValue(sdk);

      const result = getModel('github-copilot:claude-like', { aiPreferences: copilotPreferences, getApiKey });

      expect(sdk.chat).toHaveBeenCalledWith('claude-like');
      expect(sdk.responses).not.toHaveBeenCalled();
      expect(sdk).not.toHaveBeenCalled();
      expect(result).toEqual({ via: 'chat', modelId: 'claude-like' });
    });

    it('uses Chat Completions for catalog entries saved before apiFormat existed', () => {
      const sdk = makeMockSdk();
      createOpenAI.mockReturnValue(sdk);

      getModel('github-copilot:stale-entry', { aiPreferences: copilotPreferences, getApiKey });

      expect(sdk.chat).toHaveBeenCalledWith('stale-entry');
      expect(sdk.responses).not.toHaveBeenCalled();
    });

    it('uses the Responses API for responses-only models', () => {
      const sdk = makeMockSdk();
      createOpenAI.mockReturnValue(sdk);

      const result = getModel('github-copilot:gpt-responses-only', { aiPreferences: copilotPreferences, getApiKey });

      expect(sdk.responses).toHaveBeenCalledWith('gpt-responses-only');
      expect(sdk.chat).not.toHaveBeenCalled();
      expect(result.modelId).toBe('gpt-responses-only');
    });

    it('ignores apiFormatOverride, which only applies to custom endpoints', () => {
      const sdk = makeMockSdk();
      createOpenAI.mockReturnValue(sdk);

      getModel('github-copilot:claude-like', { aiPreferences: copilotPreferences, getApiKey, apiFormatOverride: 'responses' });

      expect(sdk.chat).toHaveBeenCalledWith('claude-like');
      expect(sdk.responses).not.toHaveBeenCalled();
    });
  });
});
