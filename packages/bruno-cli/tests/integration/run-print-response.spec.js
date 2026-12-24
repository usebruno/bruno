const { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } = require('@jest/globals');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { runCli, runCollection } = require('./helpers/run-cli');
const { startLocalServer } = require('./helpers/local-server');
const { stripAnsi } = require('./helpers/strip-ansi');

// Spacing and a number above 2^53 that a parse/re-serialise round trip would both change
const RAW_JSON = '{"id":12345678901234567890,   "path":"/json"}';
// Larger than a pipe buffer, so an early process.exit() would truncate it
const LARGE_ERROR_BODY = `${'x'.repeat(256 * 1024)}END`;

const respond = (req, res) => {
  if (req.url === '/json') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(RAW_JSON);
  }
  if (req.url === '/fail') {
    res.writeHead(500, { 'Content-Type': 'text/plain' });
    return res.end(LARGE_ERROR_BODY);
  }
  res.writeHead(200, { 'Content-Type': 'text/plain', 'X-Request-Path': req.url });
  res.end(`hello from ${req.url}`);
};

const writeFixtureFile = (filePath, content) => {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content);
};

const httpRequest = (name, seq, url, { preRequest = '', postResponse = '' } = {}) => `meta {
  name: ${name}
  type: http
  seq: ${seq}
}

get {
  url: ${url}
  body: none
  auth: none
}

script:pre-request {
  ${preRequest}
}

script:post-response {
  console.log('log from ${name}');
  ${postResponse}
}

tests {
  test("status is 200", function() {
    expect(res.getStatus()).to.equal(200);
  });
}
`;

describe('CLI run --print-response', () => {
  let server;
  let tmpDir;

  beforeAll(async () => {
    server = await startLocalServer(respond);
  });

  afterAll(async () => {
    await server.close();
  });

  beforeEach(() => {
    tmpDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'bru-cli-print-response-')));
    writeFixtureFile(
      path.join(tmpDir, 'bruno.json'),
      JSON.stringify({ version: '1', name: 'print-response', type: 'collection' }, null, 2) + '\n'
    );
    writeFixtureFile(path.join(tmpDir, 'collection.bru'), 'meta {\n  name: print-response\n  seq: 1\n}\n');
    writeFixtureFile(path.join(tmpDir, 'json.bru'), httpRequest('json', 1, `${server.baseUrl}/json`));
    writeFixtureFile(path.join(tmpDir, 'text.bru'), httpRequest('text', 2, `${server.baseUrl}/text`));
    writeFixtureFile(path.join(tmpDir, 'fail.bru'), httpRequest('fail', 3, `${server.baseUrl}/fail`));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('writes the raw response body to stdout and everything else to stderr', async () => {
    // The flag goes before the path on purpose: it must not swallow the path as a value
    const { stdout, stderr } = await runCollection(tmpDir, ['run', '--print-response', 'json.bru']);

    expect(stdout).toBe(RAW_JSON);

    const errOutput = stripAnsi(stderr);
    expect(errOutput).toContain('log from json');
    expect(errOutput).toContain('status is 200');
    expect(errOutput).toContain('Execution Summary');
  });

  it('prints the body as received even when a post-response script replaces it', async () => {
    writeFixtureFile(
      path.join(tmpDir, 'json.bru'),
      httpRequest('json', 1, `${server.baseUrl}/json`, { postResponse: `res.setBody('changed by script');` })
    );

    const { stdout } = await runCollection(tmpDir, ['run', '--print-response', 'json.bru']);

    expect(stdout).toBe(RAW_JSON);
  });

  it('prints the body as received even when a developer-mode script writes into the buffer', async () => {
    writeFixtureFile(
      path.join(tmpDir, 'json.bru'),
      httpRequest('json', 1, `${server.baseUrl}/json`, { postResponse: `res.getDataBuffer()[0] = 0x58;` })
    );

    const { stdout } = await runCli(
      ['run', 'json.bru', '--print-response', '--sandbox', 'developer', '--noproxy'],
      tmpDir
    );

    expect(stdout).toBe(RAW_JSON);
  });

  it('prints the status line, headers and a non-JSON body in full mode', async () => {
    const { stdout } = await runCollection(tmpDir, ['run', 'text.bru', '--print-response-mode', 'full']);

    expect(stdout).toMatch(/^HTTP\/1\.1 200 OK\n/);
    expect(stdout).toMatch(/\nx-request-path: \/text\n/);
    expect(stdout.endsWith('\n\nhello from /text\n')).toBe(true);
  });

  it('prints headers and a separator per request when running several requests', async () => {
    const { stdout } = await runCollection(tmpDir, ['run', 'json.bru', 'text.bru', '--print-response-mode', 'headers']);

    const blocks = stdout.split(/^(?=### )/m);
    expect(blocks).toHaveLength(2);
    expect(blocks[0]).toMatch(/^### json\.bru\nHTTP\/1\.1 200 OK\n/);
    expect(blocks[1]).toMatch(/^### text\.bru\nHTTP\/1\.1 200 OK\n/);
    expect(stdout).not.toContain('hello from');
  });

  it('keeps a marked separator for skipped and errored requests when running several requests', async () => {
    writeFixtureFile(
      path.join(tmpDir, 'nested', 'skip.bru'),
      httpRequest('skip', 4, `${server.baseUrl}/text`, { preRequest: 'bru.runner.skipRequest();' })
    );
    writeFixtureFile(
      path.join(tmpDir, 'nested', 'broken.bru'),
      httpRequest('broken', 5, `${server.baseUrl}/text`, { preRequest: 'throw new Error("boom");' })
    );

    const { code, stdout } = await runCli(
      ['run', 'text.bru', 'nested/skip.bru', 'nested/broken.bru', '--print-response', '--sandbox', 'developer', '--noproxy'],
      tmpDir
    );

    expect(code).toBe(1);
    expect(stdout).toBe(
      '### text.bru\nhello from /text\n'
      + `### ${path.join('nested', 'skip.bru')} [skipped]\n`
      + `### ${path.join('nested', 'broken.bru')} [error: boom]\n`
    );
  });

  it('separates the responses of a single request that bru.setNextRequest() runs again', async () => {
    writeFixtureFile(
      path.join(tmpDir, 'text.bru'),
      httpRequest('text', 2, `${server.baseUrl}/text`, {
        postResponse: 'if (!bru.getVar("ranTwice")) { bru.setVar("ranTwice", true); bru.setNextRequest("text"); }'
      })
    );

    const { stdout } = await runCollection(tmpDir, ['run', 'text.bru', '--print-response']);

    expect(stdout).toBe('### text.bru\nhello from /text\n### text.bru\nhello from /text\n');
  });

  it('still writes the response body to the reports, without the raw bytes', async () => {
    const reportPath = path.join(tmpDir, 'report.json');
    const junitPath = path.join(tmpDir, 'report.xml');

    const { stdout } = await runCollection(tmpDir, [
      'run', 'json.bru', '--print-response', '--reporter-json', reportPath, '--reporter-junit', junitPath
    ]);

    expect(stdout).toBe(RAW_JSON);
    const [result] = JSON.parse(fs.readFileSync(reportPath, 'utf8')).results;
    expect(result.response.data).toEqual({ id: 12345678901234567890, path: '/json' });
    expect(result).not.toHaveProperty('rawResponseBody');
    expect(fs.readFileSync(junitPath, 'utf8')).toContain('status is 200');
  });

  it('flushes the whole body of a failing request before exiting with code 1', async () => {
    const { code, stdout, stderr } = await runCli(
      ['run', 'fail.bru', '--print-response', '--sandbox', 'developer', '--noproxy'],
      tmpDir
    );

    expect(code).toBe(1);
    expect(stdout).toBe(LARGE_ERROR_BODY);
    expect(stripAnsi(stderr)).toContain('status is 200');
  });
});
