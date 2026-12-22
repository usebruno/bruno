const { describe, it, expect } = require('@jest/globals');
const BrunoRequest = require('@usebruno/js/src/bruno-request');
const interpolateVars = require('../../src/runner/interpolate-vars');

const runFlow = (url, { pathParams = [], envVars = {} } = {}) => {
  const request = { url, method: 'GET', headers: {}, pathParams };

  const templated = new BrunoRequest(request);
  const preRequest = {
    host: templated.getHost(),
    path: templated.getPath(),
    queryString: templated.getQueryString()
  };

  interpolateVars(request, envVars, {}, {});

  const resolved = new BrunoRequest(request);
  const postResponse = {
    host: resolved.getHost(),
    path: resolved.getPath(),
    queryString: resolved.getQueryString()
  };

  return { preRequest, postResponse };
};

describe('structured query serialization on send', () => {
  it.each([true, false])('uses the query from a scripted URL replacement with URL encoding %s', (encodeUrl) => {
    const request = {
      url: 'http://localhost:8081/search?q=fish&chips=yes',
      headers: {},
      queryParams: [{ name: 'q', value: 'fish&chips=yes' }],
      settings: { encodeUrl }
    };
    new BrunoRequest(request).setUrl('http://localhost:8081/menu?q=fish&chips=yes');
    interpolateVars(request, {}, {}, {}, { forSend: true });

    const url = new URL(request.url);
    expect(url.pathname).toBe('/menu');
    expect([...url.searchParams]).toEqual([['q', 'fish'], ['chips', 'yes']]);
  });

  it.each([true, false])('preserves query row boundaries with URL encoding %s', (encodeUrl) => {
    const request = {
      url: 'http://localhost:8081/search/:id?q=inline&q=fish&chips&q={{meal}}&literal=%26&raw=25%'
        + (encodeUrl ? '' : '#section'),
      headers: {},
      pathParams: [{ name: 'id', value: '42' }],
      queryParams: [
        { name: 'q', value: 'fish&chips' },
        { name: 'q', value: '{{meal}}' },
        { name: 'literal', value: '%26' },
        { name: 'raw', value: '25%' }
      ],
      settings: { encodeUrl }
    };
    interpolateVars(request, { meal: 'tea&toast#side' }, {}, {}, { forSend: true });

    const url = new URL(request.url);
    expect(url.pathname).toBe('/search/42');
    expect(url.hash).toBe(encodeUrl ? '' : '#section');
    expect([...url.searchParams]).toEqual([
      ['q', 'inline'],
      ['q', 'fish&chips'],
      ['q', 'tea&toast#side'],
      ['literal', encodeUrl ? '%26' : '&'],
      ['raw', '25%']
    ]);
  });

  it.each([true, false])('lets a URL bar template expand into several query fields with URL encoding %s', (encodeUrl) => {
    const request = {
      url: 'http://localhost:8081/search?inline=1&q={{a}}',
      headers: {},
      queryParams: [{ name: 'q', value: '{{a}}' }],
      settings: { encodeUrl }
    };
    interpolateVars(request, { a: '1&x=2' }, {}, {}, { forSend: true });

    expect([...new URL(request.url).searchParams]).toEqual([['inline', '1'], ['q', '1'], ['x', '2']]);
  });

  it.each([true, false])('sends an escaped imported query from its raw rows with URL encoding %s', (encodeUrl) => {
    const request = {
      url: 'http://localhost:8081/search?inline=1&q=fish%26chips&meal={{meal}}&literal=%26',
      headers: {},
      queryParams: [
        { name: 'q', value: 'fish&chips' },
        { name: 'meal', value: '{{meal}}' },
        { name: 'literal', value: '%26' }
      ],
      settings: { encodeUrl }
    };
    interpolateVars(request, { meal: 'tea&toast' }, {}, {}, { forSend: true });

    expect([...new URL(request.url).searchParams]).toEqual([
      ['inline', '1'], ['q', 'fish&chips'], ['meal', 'tea&toast'], ['literal', encodeUrl ? '%26' : '&']
    ]);
  });
});

describe('request url as seen by pre-request and post-response scripts', () => {
  it('resolves a templated host, query and path params', () => {
    const flow = runFlow('{{BASEURL}}/path/:p1/:p2?a={{A}}', {
      pathParams: [
        { name: 'p1', value: '10' },
        { name: 'p2', value: '{{P2}}' }
      ],
      envVars: { BASEURL: 'https://api.example.com:8080', A: '1', P2: '20' }
    });

    expect(flow.preRequest).toEqual({
      host: '{{BASEURL}}',
      path: '/path/10/{{P2}}',
      queryString: 'a={{A}}'
    });

    expect(flow.postResponse).toEqual({
      host: 'api.example.com:8080',
      path: '/path/10/20',
      queryString: 'a=1'
    });
  });

  // without path params interpolateVars() keeps the fragment
  it('excludes a fragment in both phases', () => {
    const flow = runFlow('{{BASEURL}}/path?a={{A}}#section', {
      envVars: { BASEURL: 'https://api.example.com', A: '1' }
    });

    expect(flow.preRequest).toEqual({ host: '{{BASEURL}}', path: '/path', queryString: 'a={{A}}' });
    expect(flow.postResponse).toEqual({ host: 'api.example.com', path: '/path', queryString: 'a=1' });
  });

  it('excludes credentials in both phases', () => {
    const flow = runFlow('https://user:pass@{{HOST}}/path/:p1', {
      pathParams: [{ name: 'p1', value: '10' }],
      envVars: { HOST: 'api.example.com' }
    });

    expect(flow.preRequest).toEqual({ host: '{{HOST}}', path: '/path/10', queryString: '' });
    expect(flow.postResponse).toEqual({ host: 'api.example.com', path: '/path/10', queryString: '' });
  });
});
