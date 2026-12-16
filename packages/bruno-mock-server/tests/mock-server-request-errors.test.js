const fs = require('fs');
const os = require('os');
const path = require('path');
const { start, stop, getLog, suggestPort } = require('../src/mock-server');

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
