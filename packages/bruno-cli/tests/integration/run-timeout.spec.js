const { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } = require('@jest/globals');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { runCli } = require('./helpers/run-cli');

const writeFixtureFile = (filePath, content) => {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content);
};

describe('CLI run — --timeout', () => {
  let server;
  let port;
  let tmpDir;

  // Responds after 1s, so a 100ms timeout always fires and no timeout always succeeds.
  beforeAll(async () => {
    server = http.createServer((req, res) => {
      const timer = setTimeout(() => {
        if (!res.destroyed) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true }));
        }
      }, 1000);
      req.on('close', () => clearTimeout(timer));
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = server.address().port;
  });

  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bru-cli-timeout-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const stageCollection = (settings = '') => {
    writeFixtureFile(
      path.join(tmpDir, 'bruno.json'),
      JSON.stringify({ version: '1', name: 'timeout', type: 'collection' }, null, 2) + '\n'
    );
    writeFixtureFile(path.join(tmpDir, 'collection.bru'), 'meta {\n  name: timeout\n  seq: 1\n}\n');
    writeFixtureFile(path.join(tmpDir, 'req.bru'), `meta {
  name: req
  type: http
  seq: 1
}

get {
  url: http://127.0.0.1:${port}/slow
  body: none
  auth: none
}
${settings}`);
  };

  it('fails the request when --timeout is shorter than the response time', async () => {
    stageCollection();

    const { code, stdout, stderr } = await runCli(['run', 'req.bru', '--noproxy', '--timeout', '100'], tmpDir);

    expect(code).not.toBe(0);
    expect(stdout + stderr).toMatch(/timeout/i);
  });

  it('overrides the timeout set on the request', async () => {
    stageCollection('\nsettings {\n  timeout: 100\n}\n');

    const { code } = await runCli(['run', 'req.bru', '--noproxy', '--timeout', '5000'], tmpDir);

    expect(code).toBe(0);
  });

  it('disables the request timeout with --timeout 0', async () => {
    stageCollection('\nsettings {\n  timeout: 100\n}\n');

    const { code } = await runCli(['run', 'req.bru', '--noproxy', '--timeout', '0'], tmpDir);

    expect(code).toBe(0);
  });

  it('rejects an invalid --timeout value', async () => {
    stageCollection();

    const { code, stdout, stderr } = await runCli(['run', 'req.bru', '--noproxy', '--timeout', '-5'], tmpDir);

    expect(code).not.toBe(0);
    expect(stdout + stderr).toMatch(/Invalid timeout/);
  });

  it('preserves req.setTimeout() from a pre-request script when --timeout is not passed', async () => {
    stageCollection('\nscript:pre-request {\n  req.setTimeout(100);\n}\n');

    const { code, stdout, stderr } = await runCli(['run', 'req.bru', '--noproxy'], tmpDir);

    expect(code).not.toBe(0);
    expect(stdout + stderr).toMatch(/timeout/i);
  });

  it('disables req.setTimeout() from a pre-request script with --timeout 0', async () => {
    stageCollection('\nscript:pre-request {\n  req.setTimeout(100);\n}\n');

    const { code } = await runCli(['run', 'req.bru', '--noproxy', '--timeout', '0'], tmpDir);

    expect(code).toBe(0);
  });

  it('overrides req.setTimeout() from a pre-request script with a positive --timeout', async () => {
    stageCollection('\nscript:pre-request {\n  req.setTimeout(100);\n}\n');

    const { code } = await runCli(['run', 'req.bru', '--noproxy', '--timeout', '5000'], tmpDir);

    expect(code).toBe(0);
  });
});
