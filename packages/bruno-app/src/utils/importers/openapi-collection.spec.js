import { openApiToBruno } from '@usebruno/converters';
import { convertOpenapiInWorker } from './openapi-worker';
import { convertOpenapiToBruno, isOpenApiSpec } from './openapi-collection';

jest.mock('@usebruno/converters', () => ({
  openApiToBruno: jest.fn(() => ({ name: 'In thread' }))
}));

jest.mock('./openapi-worker', () => ({
  convertOpenapiInWorker: jest.fn(async () => ({ name: 'In worker' }))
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
    expect(convertOpenapiInWorker).toHaveBeenCalledWith({ spec }, options);
    expect(openApiToBruno).not.toHaveBeenCalled();
  });

  it('hands the worker the spec text instead of the parsed spec when it has it', async () => {
    global.Worker = class {};

    await convertOpenapiToBruno(spec, { ...options, specText: 'openapi: 3.0.3' });
    expect(convertOpenapiInWorker).toHaveBeenCalledWith({ text: 'openapi: 3.0.3' }, options);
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
