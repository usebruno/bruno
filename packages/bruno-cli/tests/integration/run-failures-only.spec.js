const { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } = require('@jest/globals');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { runCli } = require('./helpers/run-cli');

describe('CLI run --failures-only', () => {
  let server;
  let port;
  let tmpDir;

  beforeAll(async () => {
    server = http.createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{}');
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = server.address().port;
  });

  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bru-failures-only-'));
    fs.writeFileSync(path.join(tmpDir, 'bruno.json'), JSON.stringify({
      version: '1', name: 'failures-only', type: 'collection'
    }));
    fs.writeFileSync(path.join(tmpDir, 'collection.bru'), 'meta {\n  name: failures-only\n  seq: 1\n}\n');
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const writeRequest = (withFailure) => {
    const failingTest = withFailure ? '  test("failure-only-failing-test", () => { expect(1).to.equal(2); });\n' : '';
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

tests {
  test("failure-only-passing-test", () => { expect(1).to.equal(1); });
${failingTest}}
`);
  };

  it.each([false, true])('keeps full reports and exit status with failures-only=%s', async (failuresOnly) => {
    writeRequest(true);
    const reportPath = path.join(tmpDir, 'report.json');
    const args = ['run', 'ping.bru', '--sandbox', 'developer', '--noproxy', '--reporter-json', reportPath];
    if (failuresOnly) args.push('--failures-only');

    const result = await runCli(args, tmpDir);

    expect(result.code).toBe(1);
    expect(result.stdout).toContain('failure-only-failing-test');
    if (failuresOnly) {
      expect(result.stdout).not.toContain('failure-only-passing-test');
    } else {
      expect(result.stdout).toContain('failure-only-passing-test');
    }
    const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
    expect(report.results[0].testResults).toEqual(expect.arrayContaining([
      expect.objectContaining({ description: 'failure-only-passing-test', status: 'pass' }),
      expect.objectContaining({ description: 'failure-only-failing-test', status: 'fail' })
    ]));
  }, 60_000);

  it('omits the passing test detail on an all-passing run without changing success', async () => {
    writeRequest(false);
    const result = await runCli(['run', 'ping.bru', '--sandbox', 'developer', '--noproxy', '--failures-only'], tmpDir);

    expect(result.code).toBe(0);
    expect(result.stdout).not.toContain('failure-only-passing-test');
    expect(result.stdout).toContain('Ran all requests');
  }, 60_000);
});
