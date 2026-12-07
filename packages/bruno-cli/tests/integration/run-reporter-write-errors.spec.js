const { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } = require('@jest/globals');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { runCli } = require('./helpers/run-cli');
const { EXIT_STATUS } = require('../../src/constants');

describe('CLI run - reporter output writes', () => {
  let server;
  let port;
  let tmpDir;

  beforeAll(async () => {
    server = http.createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = server.address().port;
  });

  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bru-cli-reporter-'));
    fs.writeFileSync(path.join(tmpDir, 'bruno.json'), JSON.stringify({
      version: '1', name: 'reporter-write', type: 'collection'
    }));
    fs.writeFileSync(path.join(tmpDir, 'collection.bru'), 'meta {\n  name: reporter-write\n  seq: 1\n}\n');
    fs.writeFileSync(path.join(tmpDir, 'ping.bru'), `meta {
  name: ping
  type: http
  seq: 1
}

get {
  url: http://127.0.0.1:${port}/ping
  body: none
  auth: none
}
`);
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it.each(['html', 'junit', 'json'])('reports failed %s writes without a success message', async (format) => {
    const output = path.join(tmpDir, 'report-output');
    fs.mkdirSync(output);

    const result = await runCli(['run', 'ping.bru', '--noproxy', '--sandbox', 'developer', `--reporter-${format}`, output], tmpDir);

    expect(result.code).toBe(EXIT_STATUS.ERROR_GENERIC);
    expect(result.stdout).not.toContain(`Wrote ${format} results`);
    expect(result.stdout).toContain('Something went wrong');
    expect(fs.statSync(output).isDirectory()).toBe(true);
  }, 60_000);

  it.each(['html', 'junit', 'json'])('writes a valid %s report before logging success', async (format) => {
    const output = path.join(tmpDir, 'report-output');

    const result = await runCli(['run', 'ping.bru', '--noproxy', '--sandbox', 'developer', `--reporter-${format}`, output], tmpDir);

    expect(result.code).toBe(0);
    expect(result.stdout).toContain(`Wrote ${format} results`);
    expect(fs.statSync(output).isFile()).toBe(true);
    expect(fs.statSync(output).size).toBeGreaterThan(0);
  }, 60_000);
});
