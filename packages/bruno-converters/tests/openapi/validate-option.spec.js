import { describe, it, expect, jest, afterEach } from '@jest/globals';
import { collectionSchema } from '@usebruno/schema';
import openApiToBruno from '../../src/openapi/openapi-to-bruno';

const paths = { '/pets': { get: { operationId: 'listPets', responses: {} } } };

describe.each([
  ['OpenAPI 3', { openapi: '3.0.0', info: { title: 'Petstore' }, servers: [{ url: 'https://api.example.com' }], paths }],
  ['Swagger 2', { swagger: '2.0', info: { title: 'Petstore' }, host: 'api.example.com', schemes: ['https'], paths }]
])('%s validate option', (_label, spec) => {
  afterEach(() => jest.restoreAllMocks());

  it('validates the collection by default', () => {
    const validate = jest.spyOn(collectionSchema, 'validateSync');
    openApiToBruno(spec);
    expect(validate).toHaveBeenCalledTimes(1);
  });

  it('returns the collection unvalidated with validate: false', () => {
    const validate = jest.spyOn(collectionSchema, 'validateSync');
    const collection = openApiToBruno(spec, { validate: false });
    expect(validate).not.toHaveBeenCalled();
    expect(collection.items.map((item) => item.name)).toEqual(['listPets']);
    expect(() => collectionSchema.validateSync(collection)).not.toThrow();
  });
});
