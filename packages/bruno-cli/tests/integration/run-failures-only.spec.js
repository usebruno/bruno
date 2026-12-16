const { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } = require('@jest/globals');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { stripVTControlCharacters } = require('node:util');
const { runCli } = require('./helpers/run-cli');

const passingResultRow = /^[ \t]*✓ failure-only-passing-test[ \t]*$/m;
const failingResultRow = /^[ \t]*✕ failure-only-failing-test[ \t]*$/m;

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
    const output = stripVTControlCharacters(result.stdout);
    expect(output).toMatch(failingResultRow);
    if (failuresOnly) {
      expect(output).not.toMatch(passingResultRow);
    } else {
      expect(output).toMatch(passingResultRow);
    }
    const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
    expect(report.results[0].testResults).toEqual(expect.arrayContaining([
      expect.objectContaining({ description: 'failure-only-passing-test', status: 'pass' }),
      expect.objectContaining({ description: 'failure-only-failing-test', status: 'fail' })
    ]));
  }, 60_000);

  it.each([false, true])('filters only JSON details and retains the full summary with failures=%s', async (withFailure) => {
    writeRequest(withFailure);
    const fullPath = path.join(tmpDir, 'full.json');
    const filteredPath = path.join(tmpDir, 'filtered.json');
    const args = ['run', 'ping.bru', '--sandbox', 'developer', '--noproxy'];
    const fullRun = await runCli([...args, '--reporter-json', fullPath], tmpDir);
    const filteredRun = await runCli([...args, '--reporter-json', filteredPath, '--reporter-json-failures-only'], tmpDir);

    expect(fullRun.code).toBe(withFailure ? 1 : 0);
    expect(filteredRun.code).toBe(fullRun.code);
    expect(stripVTControlCharacters(filteredRun.stdout)).toMatch(passingResultRow);
    const full = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
    const filtered = JSON.parse(fs.readFileSync(filteredPath, 'utf8'));

    expect(filtered.summary).toEqual(full.summary);
    expect(full.results).toHaveLength(1);
    if (withFailure) {
      expect(filtered.results).toHaveLength(1);
      expect(filtered.results[0].testResults).toEqual([
        expect.objectContaining({ description: 'failure-only-failing-test', status: 'fail' })
      ]);
    } else {
      expect(filtered.results).toEqual([]);
    }
  }, 60_000);

  it('omits the passing test detail on an all-passing run without changing success', async () => {
    writeRequest(false);
    const result = await runCli(['run', 'ping.bru', '--sandbox', 'developer', '--noproxy', '--failures-only'], tmpDir);

    expect(result.code).toBe(0);
    expect(stripVTControlCharacters(result.stdout)).not.toMatch(passingResultRow);
    expect(result.stdout).toContain('Ran all requests');
  }, 60_000);
});
