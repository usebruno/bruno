import { openApiToBruno } from '@usebruno/converters';
import { convertOpenapiInWorker } from 'workers/openapi';
import { convertOpenapiToBruno, isOpenApiSpec } from './openapi-collection';

jest.mock('@usebruno/converters', () => ({
  openApiToBruno: jest.fn(() => ({ name: 'In thread' }))
}));

jest.mock('workers/openapi', () => ({
  convertOpenapiInWorker: jest.fn(async () => ({ name: 'In worker' })),
  isSpecSummary: (data) => data?.isSummary === true
}));

describe('isOpenApiSpec', () => {
  it.each([
    ['OpenAPI 3.0', { openapi: '3.0.3', info: { title: 'A' } }],
    ['OpenAPI 3.1', { openapi: '3.1.0', info: { title: 'A' } }],
    ['Swagger 2.0', { swagger: '2.0', info: { title: 'A' } }]
  ])('accepts %s', (_, doc) => {
    expect(isOpenApiSpec(doc)).toBe(true);
  });

  it.each([
    ['null (unparseable file)', null],
    ['empty object', {}],
    ['missing info block', { openapi: '3.0.0' }],
    ['numeric version', { openapi: 3, info: {} }],
    ['blank version', { openapi: '   ', info: {} }],
    ['a Postman collection', { info: { name: 'P', schema: 'https://schema.getpostman.com' }, item: [] }],
    ['a string', 'openapi: 3.0.0']
  ])('rejects %s', (_, doc) => {
    expect(isOpenApiSpec(doc)).toBe(false);
  });
});

describe('convertOpenapiToBruno', () => {
  const spec = { openapi: '3.0.3', info: { title: 'A' } };
  const options = { groupBy: 'tags' };

  afterEach(() => {
    delete global.Worker;
  });

  it('converts in a worker when workers are available', async () => {
    global.Worker = class {};

    await expect(convertOpenapiToBruno(spec, options)).resolves.toEqual({ name: 'In worker' });
    expect(convertOpenapiInWorker).toHaveBeenCalledWith({ spec, text: undefined }, options);
    expect(openApiToBruno).not.toHaveBeenCalled();
  });

  it('hands the worker the spec text along with the spec', async () => {
    global.Worker = class {};

    await convertOpenapiToBruno(spec, { ...options, specText: 'openapi: 3.0.3' });
    expect(convertOpenapiInWorker).toHaveBeenCalledWith({ spec, text: 'openapi: 3.0.3' }, options);
  });

  it.each([
    ['the spec', spec, spec],
    ['the text, for a summary', { openapi: '3.0.3', info: { title: 'A' }, isSummary: true }, { openapi: '3.0.3' }]
  ])('converts %s in the calling thread when the worker cannot run', async (_, data, converted) => {
    global.Worker = class {};
    convertOpenapiInWorker.mockRejectedValueOnce(Object.assign(new Error('failed to load'), { workerFailed: true }));

    await expect(convertOpenapiToBruno(data, { ...options, specText: 'openapi: 3.0.3' })).resolves.toEqual({ name: 'In thread' });
    expect(openApiToBruno).toHaveBeenCalledWith(converted, options);
  });

  it('converts in the calling thread when workers are unavailable', async () => {
    await expect(convertOpenapiToBruno(spec, options)).resolves.toEqual({ name: 'In thread' });
    expect(openApiToBruno).toHaveBeenCalledWith(spec, options);
    expect(convertOpenapiInWorker).not.toHaveBeenCalled();
  });

  it('reports a worker failure as an import error', async () => {
    global.Worker = class {};
    convertOpenapiInWorker.mockRejectedValueOnce(new Error('bad spec'));
    jest.spyOn(console, 'error').mockImplementation(() => {});

    await expect(convertOpenapiToBruno(spec, options)).rejects.toThrow('Import collection failed: bad spec');
  });
});
