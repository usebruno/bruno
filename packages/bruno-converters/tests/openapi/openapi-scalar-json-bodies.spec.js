import { describe, it, expect } from '@jest/globals';
import openApiToBruno from '../../src/openapi/openapi-to-bruno';

const createSpec = (version, schema) => {
  const responses = { 200: { description: 'OK' } };
  const info = { title: 'Scalar JSON body', version: '1.0' };
  if (version === 'swagger') {
    return {
      swagger: '2.0',
      info,
      host: 'api.example.com',
      consumes: ['application/json'],
      paths: {
        '/value': {
          post: {
            summary: 'Set value',
            parameters: [{ in: 'body', name: 'body', schema }],
            responses
          }
        }
      }
    };
  }
  return {
    openapi: '3.0.0',
    info,
    servers: [{ url: 'https://api.example.com' }],
    paths: {
      '/value': {
        post: {
          summary: 'Set value',
          requestBody: { content: { 'application/json': { schema } } },
          responses
        }
      }
    }
  };
};

describe.each(['openapi', 'swagger'])('%s JSON body generation', (version) => {
  it.each([
    [{ type: 'boolean' }, false],
    [{ type: 'integer' }, 0],
    [{ type: 'number' }, 0],
    [{ type: 'string' }, ''],
    [{ type: 'string', enum: ['active', 'inactive'] }, 'active'],
    [{ type: 'boolean', example: false }, false],
    [{ type: 'integer', example: 42 }, 42],
    [{ type: 'object', properties: { active: { type: 'boolean' } } }, { active: false }],
    [{ type: 'array', items: { type: 'integer' } }, [0]]
  ])('generates the declared JSON body for %j', (schema, expected) => {
    const collection = openApiToBruno(createSpec(version, schema));

    expect(collection.items).toHaveLength(1);
    const body = collection.items[0].request.body;
    expect(body.mode).toBe('json');
    expect(JSON.parse(body.json)).toEqual(expected);
  });
});
