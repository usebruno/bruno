const { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } = require('@jest/globals');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { runCli } = require('./helpers/run-cli');

describe('CLI run --tests-only with inherited tests', () => {
  let server;
  let port;
  let tmpDir;
  const inheritedTest = '\ntests {\n  test("inherited", function() { expect(true).to.equal(true); });\n}\n';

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
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bru-cli-tests-only-'));
    fs.writeFileSync(path.join(tmpDir, 'bruno.json'), JSON.stringify({
      version: '1', name: 'tests-only', type: 'collection'
    }));
    fs.writeFileSync(path.join(tmpDir, 'collection.bru'), 'meta {\n  name: tests-only\n  seq: 1\n}\n');
    fs.mkdirSync(path.join(tmpDir, 'nested'));
    fs.writeFileSync(path.join(tmpDir, 'nested', 'folder.bru'), 'meta {\n  name: nested\n  seq: 2\n}\n');

    const request = (name) => `meta {
  name: ${name}
  type: http
  seq: 1
}

get {
  url: http://127.0.0.1:${port}/ping
  body: none
  auth: none
}
`;
    fs.writeFileSync(path.join(tmpDir, 'plain.bru'), request('plain'));
    fs.writeFileSync(path.join(tmpDir, 'nested', 'child.bru'), request('child'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const runTestsOnly = async () => {
    const reportPath = path.join(tmpDir, 'report.json');
    const result = await runCli(['run', '--tests-only', '--sandbox', 'developer', '--noproxy', '--reporter-json', reportPath], tmpDir);
    expect(result.code).toBe(0);
    const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
    return (Array.isArray(report) ? report[0] : report).results;
  };

  it('runs requests with collection-level tests', async () => {
    fs.appendFileSync(path.join(tmpDir, 'collection.bru'), inheritedTest);

    const results = await runTestsOnly();

    expect(results.map((result) => result.name).sort()).toEqual(['child', 'plain']);
    for (const result of results) {
      expect(result.testResults).toEqual(expect.arrayContaining([expect.objectContaining({ description: 'inherited', status: 'pass' })]));
    }
  }, 60_000);

  it('runs requests inheriting folder-level tests but excludes unrelated siblings', async () => {
    fs.appendFileSync(path.join(tmpDir, 'nested', 'folder.bru'), inheritedTest);

    const results = await runTestsOnly();

    expect(results.map((result) => result.name)).toEqual(['child']);
    expect(results[0].testResults).toEqual(expect.arrayContaining([expect.objectContaining({ description: 'inherited', status: 'pass' })]));
  }, 60_000);
});
