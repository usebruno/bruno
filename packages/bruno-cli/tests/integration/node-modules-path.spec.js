const { afterAll, beforeAll, describe, expect, it } = require('@jest/globals');
const fs = require('node:fs');
const path = require('node:path');

const { runCli, runCollection } = require('./helpers/run-cli');
const { startLocalServer } = require('./helpers/local-server');
const { createTmpDir, removeTmpDir } = require('./helpers/tmp-dir');

describe('CLI discovery in paths containing node_modules', () => {
  let collectionDir;
  let server;
  const received = [];

  beforeAll(async () => {
    collectionDir = createTmpDir('node_modules-api');
    server = await startLocalServer((req, res) => {
      received.push(req.url);
      res.end('OK');
    });

    fs.writeFileSync(path.join(collectionDir, 'bruno.json'), JSON.stringify({
      version: '1',
      name: 'Discovery',
      type: 'collection'
    }));
    fs.mkdirSync(path.join(collectionDir, 'node_modules'));

    const writeRequest = (file, name, route) => {
      fs.writeFileSync(path.join(collectionDir, file), [
        'meta {',
        '  name: ' + name,
        '  type: http',
        '  seq: 1',
        '}',
        '',
        'get {',
        '  url: ' + server.baseUrl + route,
        '  body: none',
        '  auth: none',
        '}'
      ].join('\n'));
    };
    writeRequest('ping.bru', 'VisiblePing', '/ping');
    writeRequest(path.join('node_modules', 'dependency.bru'), 'HiddenDependency', '/dependency');
  });

  afterAll(async () => {
    await server.close();
    removeTmpDir(collectionDir);
  });

  it('runs the collection without traversing its node_modules directory', async () => {
    await runCollection(collectionDir, ['run']);
    expect(received).toEqual(['/ping']);
  });

  it('includes the collection requests in generated docs', async () => {
    const { code } = await runCli(['docs', 'generate', '--no-git-link', '--output', 'docs.html'], collectionDir);

    expect(code).toBe(0);
    const html = fs.readFileSync(path.join(collectionDir, 'docs.html'), 'utf8');
    expect(html).toContain('VisiblePing');
    expect(html).not.toContain('HiddenDependency');
  });
});
