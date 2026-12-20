const { describe, it, expect, beforeEach, afterEach } = require('@jest/globals');
const fs = require('node:fs');
const path = require('node:path');
const { runCli, runCollection } = require('./helpers/run-cli');
const { startLocalServer } = require('./helpers/local-server');
const { createTmpDir, removeTmpDir } = require('./helpers/tmp-dir');

describe('bru run --pre-request-var', () => {
  let dir;

  beforeEach(() => {
    dir = createTmpDir('pre-request-var');
    fs.writeFileSync(path.join(dir, 'bruno.json'), JSON.stringify({ version: '1', name: 'CI', type: 'collection' }));
  });

  afterEach(() => removeTmpDir(dir));

  it('overrides only enabled request variables without changing other requests or files', async () => {
    const received = [];
    const server = await startLocalServer((req, res) => {
      received.push([req.url, req.headers['x-build'], req.headers['x-stage']]);
      res.end('ok');
    });

    const request = (seq, vars) => `meta {
  name: Request ${seq}
  type: http
  seq: ${seq}
}

get {
  url: ${server.baseUrl}/${seq}
  body: none
  auth: none
}

headers {
  x-build: {{build}}
  x-stage: {{stage}}
}

vars:pre-request {
${vars}
}
`;

    try {
      const first = request(1, '  build: local\n  stage: dev');
      fs.writeFileSync(path.join(dir, 'first.bru'), first);
      fs.writeFileSync(path.join(dir, 'second.bru'), request(2, '  ~build: disabled'));
      await runCollection(dir, [
        'run', '--env-var', 'build=env', '--env-var', 'stage=default',
        '--pre-request-var', 'build=old', '--pre-request-var', 'stage=ci',
        '--pre-request-var', 'build=sha=abc'
      ]);

      expect(received).toEqual([['/1', 'sha=abc', 'ci'], ['/2', 'env', 'default']]);
      expect(fs.readFileSync(path.join(dir, 'first.bru'), 'utf8')).toBe(first);
    } finally {
      await server.close();
    }
  }, 30000);

  it.each(['private-input', '   =private-input'])('rejects malformed overrides without printing the supplied value (case %#)', async (entry) => {
    const result = await runCli(['run', '--pre-request-var', entry], dir);
    expect(result.code).toBe(8);
    expect(result.stderr).toContain('--pre-request-var expects name=value');
    expect(result.stderr).not.toContain('private-input');
  }, 30000);
});
