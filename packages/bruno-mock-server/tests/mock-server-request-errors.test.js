const fs = require('fs');
const os = require('os');
const path = require('path');
const { start, stop, getLog, suggestPort } = require('../src/mock-server');
const { saveMockResponse, saveMockServer } = require('../src/mock-server-store');

describe('mock-server request errors', () => {
  const mockServerUid = 'mock-request-errors';
  let workspacePath;
  let baseUrl;

  beforeEach(async () => {
    workspacePath = fs.mkdtempSync(path.join(os.tmpdir(), 'bruno-mock-errors-'));
    const result = await start({
      mockServerUid,
      serverName: 'Errors',
      sourceType: 'manual',
      workspacePath,
      port: await suggestPort(4700)
    });
    baseUrl = result.baseUrl;
  });

  afterEach(async () => {
    await stop(mockServerUid);
    fs.rmSync(workspacePath, { recursive: true, force: true });
  });

  it('answers an invalid JSON body with a short JSON error and logs the request', async () => {
    const response = await fetch(`${baseUrl}/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"items":['
    });
    const text = await response.text();

    expect(response.status).toBe(400);
    expect(response.headers.get('content-type')).toContain('application/json');
    expect(JSON.parse(text)).toEqual({ error: 'Request body is not valid JSON' });

    expect(getLog(mockServerUid)).toEqual([
      expect.objectContaining({
        method: 'POST',
        path: '/orders',
        matched: false,
        statusCode: 400,
        error: 'Request body is not valid JSON'
      })
    ]);
  });
});

describe('mock-server interim status responses', () => {
  let workspacePath;
  let mockServerUid;

  beforeEach(() => {
    workspacePath = fs.mkdtempSync(path.join(os.tmpdir(), 'bruno-mock-interim-'));
  });

  afterEach(async () => {
    await stop(mockServerUid);
    fs.rmSync(workspacePath, { recursive: true, force: true });
  });

  it('answers a mock response with a 1xx status with a 500 error and logs it', async () => {
    const instance = saveMockServer(workspacePath, { name: 'Interim', port: 4710, sourceType: 'manual', globalDelay: 0 });
    mockServerUid = instance.uid;
    saveMockResponse({ mockServerUid, workspacePath }, {
      uid: 'proto',
      name: 'Switch',
      request: { url: '/proto', method: 'GET' },
      response: { status: 101, body: { type: 'text', content: 'hello' } },
      rules: { operator: 'AND', conditions: [] }
    });
    const { baseUrl } = await start({ mockServerUid, sourceType: 'manual', workspacePath, port: await suggestPort(4710) });

    const response = await fetch(`${baseUrl}/proto`);
    const error = '101 is an interim status and cannot be a mock response';

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error });
    expect(getLog(mockServerUid)).toEqual([
      expect.objectContaining({ path: '/proto', matched: true, statusCode: 500, error })
    ]);
  });
});
