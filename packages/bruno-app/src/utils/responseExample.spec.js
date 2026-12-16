jest.mock('utils/common', () => ({
  uuid: jest.fn(() => 'test-example-uid'),
  formatResponse: jest.fn((data) => (typeof data === 'string' ? data : JSON.stringify(data, null, 2)))
}));
import { createResponseExample } from './responseExample';

describe('createResponseExample', () => {
  it('creates a JSON response example', () => {
    const response = {
      status: 200,
      headers: {
        'content-type': 'application/json'
      },
      data: { message: 'Hello' },
      dataBuffer: Buffer.from('{"message":"Hello"}').toString('base64')
    };

    const result = createResponseExample(response, 'example', 'JSON response');

    expect(result.uid).toBeTruthy();
    expect(result.name).toBe('example');
    expect(result.description).toBe('JSON response');
    expect(result.status).toBe(200);
    expect(result.headers).toEqual([
      {
        name: 'content-type',
        value: 'application/json',
        enabled: true
      }
    ]);
    expect(result.body.type).toBe('json');
    expect(result.body.content).toContain('Hello');
  });

  it('creates a text response example', () => {
    const response = {
      status: 201,
      headers: {
        'content-type': 'text/plain'
      },
      data: 'Hello Bruno',
      dataBuffer: Buffer.from('Hello Bruno').toString('base64')
    };

    const result = createResponseExample(response, 'text-example');

    expect(result.status).toBe(201);
    expect(result.description).toBe('');
    expect(result.body.type).toBe('text');
    expect(result.body.content).toBe('Hello Bruno');
  });

  it('creates a binary response example', () => {
    const dataBuffer = Buffer.from([1, 2, 3, 4]).toString('base64');

    const response = {
      status: 200,
      headers: {
        'content-type': 'application/octet-stream'
      },
      data: null,
      dataBuffer
    };

    const result = createResponseExample(response, 'binary-example');

    expect(result.body.type).toBe('binary');
    expect(result.body.content).toBe(dataBuffer);
  });

  it('uses status 200 when response status is missing', () => {
    const response = {
      headers: {},
      data: 'Success',
      dataBuffer: Buffer.from('Success').toString('base64')
    };

    const result = createResponseExample(response, 'default-status');

    expect(result.status).toBe(200);
    expect(result.headers).toEqual([]);
  });
});
