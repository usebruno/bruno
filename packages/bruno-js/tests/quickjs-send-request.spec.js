const { AxiosError, AxiosHeaders } = require('axios');
const { makeBru, runInSandbox, expectCleanTeardown } = require('./quickjs-sandbox.helpers');

describe('bru.sendRequest errors in Safe Mode', () => {
  afterEach(() => jest.restoreAllMocks());

  const runWithError = async (error, script) => {
    const bru = makeBru();
    bru.sendRequest = jest.fn().mockRejectedValue(error);
    const outcome = await runInSandbox({ script, context: { bru } });
    expectCleanTeardown(outcome);
    expect(outcome.error).toBeNull();
    return bru.getVar('failure');
  };

  it.each([
    ['callback', `
      await bru.sendRequest('/missing', (err) => {
        bru.setVar('failure', err);
      });
    `],
    ['promise', `
      try {
        await bru.sendRequest('/missing');
      } catch (err) {
        bru.setVar('failure', err);
      }
    `]
  ])('keeps HTTP response details on a %s error', async (_, script) => {
    const response = {
      status: 404,
      statusText: 'Not Found',
      headers: new AxiosHeaders({ 'x-request-id': 'abc' }),
      data: { reason: 'missing' },
      request: {},
      config: { url: '/missing' }
    };
    const error = new AxiosError('Not found', 'ERR_BAD_REQUEST', response.config, response.request, response);
    const failure = await runWithError(error, script);

    expect(failure).toMatchObject({ message: 'Not found', code: 'ERR_BAD_REQUEST', status: 404 });
    expect(failure.response).toEqual({
      status: 404,
      statusText: 'Not Found',
      headers: { 'x-request-id': 'abc' },
      data: { reason: 'missing' }
    });
  });

  it('leaves network errors without a response', async () => {
    const failure = await runWithError(new AxiosError('Offline', 'ERR_NETWORK'), `
      await bru.sendRequest('/offline', (err) => bru.setVar('failure', err));
    `);

    expect(failure.code).toBe('ERR_NETWORK');
    expect(failure).not.toHaveProperty('response');
  });
});
