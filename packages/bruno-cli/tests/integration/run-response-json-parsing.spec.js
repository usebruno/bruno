const { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } = require('@jest/globals');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { runCli } = require('./helpers/run-cli');

describe('CLI run - response JSON parsing', () => {
  const body = '{\n  "message": "example"\n}';
  let server;
  let port;
  let tmpDir;

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      const status = Number(req.url.slice(1));
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(body);
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = server.address().port;
  });

  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bru-cli-raw-response-'));
    fs.writeFileSync(path.join(tmpDir, 'bruno.json'), JSON.stringify({
      version: '1', name: 'response-parsing', type: 'collection'
    }));
    fs.writeFileSync(path.join(tmpDir, 'collection.bru'), 'meta {\n  name: response-parsing\n  seq: 1\n}\n');
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it.each([200, 404, 500])('honors the raw response setting for HTTP %s', async (status) => {
    const request = `meta {
  name: ping
  type: http
  seq: 1
}

get {
  url: http://127.0.0.1:${port}/${status}
  body: none
  auth: none
}
`;
    const requestPath = path.join(tmpDir, 'ping.bru');
    const reportPath = path.join(tmpDir, 'report.json');

    for (const disableParsing of [false, true]) {
      fs.writeFileSync(requestPath, request + (disableParsing ? '\nscript:pre-request {\n  req.disableParsingResponseJson();\n}\n' : ''));
      const result = await runCli(['run', 'ping.bru', '--sandbox', 'developer', '--noproxy', '--reporter-json', reportPath], tmpDir);

      expect(result.code).toBe(0);
      const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
      const iteration = Array.isArray(report) ? report[0] : report;
      expect(iteration.results).toHaveLength(1);
      expect(iteration.results[0].response.status).toBe(status);
      expect(iteration.results[0].response.data).toEqual(disableParsing ? body : { message: 'example' });
    }
  }, 60_000);
});
