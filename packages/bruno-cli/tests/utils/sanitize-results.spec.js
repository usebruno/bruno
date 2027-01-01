const {
  getReferencedProcessEnvValues,
  redactReportValues
} = require('../../src/utils/sanitize-results');

describe('CLI reporter process.env secret redaction', () => {
  const requests = [
    {
      request: {
        body: {
          json: '{"token":"{{process.env.TOKEN_FROM_SHELL}}","other":"{{process.env.TOKEN_FROM_DOTENV}}"}'
        }
      }
    }
  ];

  it('collects referenced values from either shell or .env sources without masking unrelated env vars', () => {
    expect(getReferencedProcessEnvValues(requests, {
      TOKEN_FROM_SHELL: 'shell-secret',
      TOKEN_FROM_DOTENV: 'dotenv-secret',
      UNRELATED: 'public-value'
    })).toEqual(['dotenv-secret', 'shell-secret']);
  });

  it('masks those values in nested request and response report content', () => {
    const result = {
      request: { headers: { Authorization: 'Bearer shell-secret' }, data: '{"token":"shell-secret"}' },
      response: { data: { echo: 'shell-secret', nested: ['dotenv-secret', 'public-value'] } },
      error: null,
      status: 'pass'
    };

    expect(redactReportValues(result, ['shell-secret', 'dotenv-secret'])).toEqual({
      request: { headers: { Authorization: 'Bearer ********' }, data: '{"token":"********"}' },
      response: { data: { echo: '********', nested: ['********', 'public-value'] } },
      error: null,
      status: 'pass'
    });
    expect(result.response.data.echo).toBe('shell-secret');
  });

  it('skips empty and missing environment values', () => {
    expect(getReferencedProcessEnvValues(
      [{ request: { url: 'https://example.org/?key={{ process.env.EMPTY }}&x={{process.env.MISSING}}' } }],
      { EMPTY: '' }
    )).toEqual([]);
  });
});
