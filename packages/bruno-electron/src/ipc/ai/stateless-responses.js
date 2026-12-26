const { wrapLanguageModel } = require('ai');

/**
 * Wrap a Responses API model so every turn is sent inline (`store: false`).
 *
 * With `store` unset, the SDK sends earlier output items (tool calls, reasoning) as `item_reference`s
 * to the previous response. Only endpoints that keep Responses items can resolve those, so on any
 * other endpoint the follow-up after a tool call fails.
 *
 * `include` adds response fields to request, merged with any the caller already asked for.
 */
const createStatelessResponsesModel = (model, { include = [] } = {}) => wrapLanguageModel({
  model,
  middleware: {
    specificationVersion: 'v3',
    transformParams: async ({ params }) => {
      const { providerOptions = {} } = params;
      const { openai = {} } = providerOptions;
      const openaiOptions = { ...openai, store: false };
      if (include.length) {
        openaiOptions.include = [...new Set([...(openai.include || []), ...include])];
      }
      return { ...params, providerOptions: { ...providerOptions, openai: openaiOptions } };
    }
  }
});

module.exports = { createStatelessResponsesModel };
