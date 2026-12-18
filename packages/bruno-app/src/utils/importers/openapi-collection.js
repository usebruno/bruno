import { BrunoError } from 'utils/common/error';
import { openApiToBruno } from '@usebruno/converters';
import { parseSpecText } from './spec-text';

export { isOpenApiSpec, isSwagger2Spec } from './openapi-spec';

// `specText` is the spec's source text: when given, the worker parses it (or reuses the copy it parsed on file
// selection) instead of receiving the parsed spec. Large specs come back with `itemsJson` in place of `items`,
// a JSON string the main process parses, so the renderer never copies the requests.
export const convertOpenapiToBruno = async (data, { specText, ...options } = {}) => {
  try {
    if (typeof Worker === 'undefined') {
      return openApiToBruno(data, options);
    }
    const { convertOpenapiInWorker, isSpecSummary } = await import('workers/openapi');
    try {
      return await convertOpenapiInWorker({ spec: data, text: specText }, options);
    } catch (err) {
      if (!err.workerFailed) {
        throw err;
      }
      return openApiToBruno(isSpecSummary(data) ? parseSpecText(specText) : data, options);
    }
  } catch (err) {
    console.error('Error converting OpenAPI to Bruno:', err);
    throw new BrunoError('Import collection failed: ' + err.message);
  }
};

export const buildOpenApiSyncBrunoConfig = (collection, { sourceUrl, groupBy, authPlacement, requestNameSource }) => ({
  version: collection.version || '1',
  name: collection.name || 'Untitled Collection',
  type: 'collection',
  ignore: ['node_modules', '.git'],
  ...collection.brunoConfig,
  openapi: [{ sourceUrl, groupBy, authPlacement, requestNameSource, autoCheck: true, autoCheckInterval: 5 }]
});

export const releaseOpenapiWorker = async () => {
  if (typeof Worker !== 'undefined') {
    (await import('workers/openapi')).releaseOpenapiWorker();
  }
};
