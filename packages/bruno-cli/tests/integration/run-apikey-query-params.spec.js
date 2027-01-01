const { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } = require('@jest/globals');
const fs = require('fs');
const path = require('path');
const { startLocalServer } = require('./helpers/local-server');
const { runCollection } = require('./helpers/run-cli');
const { createTmpDir, removeTmpDir } = require('./helpers/tmp-dir');

// Each run spawns a fresh node process, which can outrun jest's 5s default on a loaded CI box.
const RUN_TIMEOUT = 60000;

const apiKeyAuth = (key, value) => `auth:apikey {
  key: ${key}
  value: ${value}
  placement: queryparams
}
`;

const request = (url, { auth = 'apikey', blocks = '' } = {}) => `meta {
  name: req
  type: http
}

get {
  url: ${url}
  body: none
  auth: ${auth}
}

${blocks}`;

describe('CLI run — API key auth sent as a query param', () => {
  let server;
  let receivedUrls;
  let workDir;

  beforeAll(async () => {
    server = await startLocalServer((req, res) => {
      receivedUrls.push(req.url);
      res.end();
    });
  });

  afterAll(async () => {
    await server.close();
  });

  beforeEach(() => {
    receivedUrls = [];
    workDir = createTmpDir('apikey-query-params');
  });

  afterEach(() => {
    removeTmpDir(workDir);
  });

  const run = async (files) => {
    const collection = {
      'bruno.json': JSON.stringify({ version: '1', name: 'apikey-query-params', type: 'collection' }),
      ...files
    };

    for (const [file, content] of Object.entries(collection)) {
      fs.mkdirSync(path.dirname(path.join(workDir, file)), { recursive: true });
      fs.writeFileSync(path.join(workDir, file), content);
    }

    await runCollection(workDir, [
      'run', '-r',
      '--env-var', `baseUrl=${server.baseUrl}`,
      '--env-var', `host=${server.baseUrl.replace('http://', '')}`,
      '--env-var', 'keyName=api_key',
      '--env-var', 'apiKey=a&b/c',
      '--env-var', 'empty='
    ]);

    return receivedUrls.sort();
  };

  it('resolves variables for request, folder and collection auth', async () => {
    const urls = await run({
      'collection.bru': `auth {\n  mode: apikey\n}\n\n${apiKeyAuth('{{keyName}}', '{{apiKey}}')}`,
      'from-collection.bru': request('{{baseUrl}}/collection', { auth: 'inherit' }),
      'folder/folder.bru': `meta {\n  name: folder\n}\n\nauth {\n  mode: apikey\n}\n\n${apiKeyAuth('folder_key', '{{apiKey}}')}`,
      'folder/from-folder.bru': request('{{baseUrl}}/folder', { auth: 'inherit' }),
      'from-request.bru': request('{{baseUrl}}/request', { blocks: apiKeyAuth('request_key', '{{apiKey}}') })
    });

    expect(urls).toEqual([
      '/collection?api_key=a%26b%2Fc',
      '/folder?folder_key=a%26b%2Fc',
      '/request?request_key=a%26b%2Fc'
    ]);
  }, RUN_TIMEOUT);

  it('resolves a value defined as a collection variable', async () => {
    const urls = await run({
      'collection.bru': 'vars:pre-request {\n  collectionKey: from-collection\n}\n',
      'req.bru': request('{{baseUrl}}/echo', { blocks: apiKeyAuth('key', '{{collectionKey}}') })
    });

    expect(urls).toEqual(['/echo?key=from-collection']);
  }, RUN_TIMEOUT);

  it('keeps the other query params, with or without a scheme in the URL', async () => {
    const auth = { blocks: apiKeyAuth('key', '{{apiKey}}') };
    const urls = await run({
      'with-scheme.bru': request('{{baseUrl}}/1?a=1&key=old', auth),
      'without-scheme.bru': request('{{host}}/2?a=1', auth)
    });

    expect(urls).toEqual(['/1?a=1&key=a%26b%2Fc', '/2?a=1&key=a%26b%2Fc']);
  }, RUN_TIMEOUT);

  it('encodes the value once when URL encoding is enabled', async () => {
    const urls = await run({
      'req.bru': request('{{baseUrl}}/echo?q=x y', {
        blocks: `${apiKeyAuth('key', 'a&b/c')}\nsettings {\n  encodeUrl: true\n}\n`
      })
    });

    expect(urls).toEqual(['/echo?q=x+y&key=a%26b%2Fc']);
  }, RUN_TIMEOUT);

  it('sends an empty value as is and skips a key whose name resolves to nothing', async () => {
    const urls = await run({
      'empty-name.bru': request('{{baseUrl}}/name', { blocks: apiKeyAuth('{{empty}}', '{{apiKey}}') }),
      'empty-value.bru': request('{{baseUrl}}/value', { blocks: apiKeyAuth('key', '{{empty}}') })
    });

    expect(urls).toEqual(['/name', '/value?key=']);
  }, RUN_TIMEOUT);
});
