const { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } = require('@jest/globals');
const fs = require('fs');
const path = require('path');
const { startLocalServer } = require('./helpers/local-server');
const { runCli, runCollection } = require('./helpers/run-cli');
const { createTmpDir, removeTmpDir } = require('./helpers/tmp-dir');

describe('Markdown reporter', () => {
  let server;
  let dir;

  beforeAll(async () => {
    server = await startLocalServer((_req, res) => res.end('private-response'));
  });

  afterAll(async () => {
    await server.close();
  });

  beforeEach(() => {
    dir = createTmpDir('markdown');
    fs.writeFileSync(path.join(dir, 'bruno.json'), JSON.stringify({ version: '1', name: 'Markdown', type: 'collection' }));
  });

  afterEach(() => removeTmpDir(dir));

  const writeRequest = (seq, name, expectedStatus) => {
    fs.writeFileSync(path.join(dir, `${seq}.bru`), `meta {
  name: ${name}
  type: http
  seq: ${seq}
}

post {
  url: ${server.baseUrl}/private-url
  body: text
  auth: none
}

body:text {
  private-request
}

headers {
  X-Example: private-header
}

assert {
  res.status: eq ${expectedStatus}
}
`);
  };

  it('writes a Markdown summary alongside JSON without embedding request details', async () => {
    writeRequest(1, 'Get | <item>', 200);
    fs.appendFileSync(path.join(dir, '1.bru'), `
script:pre-request {
  test("before", () => expect(true).to.equal(true));
}

script:post-response {
  test("after", () => expect(true).to.equal(true));
}

tests {
  test("status", () => expect(res.status).to.equal(200));
}
`);
    await runCollection(dir, ['run', '--reporter-markdown', 'report.md', '--reporter-json', 'report.json']);

    const report = fs.readFileSync(path.join(dir, 'report.md'), 'utf8');
    expect(report).toContain('| Get &#124; &#60;item&#62; | Passed | 200 | 3/3 | 1/1 |');
    expect(report).not.toContain('private-url');
    expect(report).not.toContain('private-header');
    expect(report).not.toContain('private-request');
    expect(report).not.toContain('private-response');
    expect(fs.existsSync(path.join(dir, 'report.json'))).toBe(true);
  }, 30000);

  it('counts script errors without publishing the error message', async () => {
    writeRequest(1, 'Script error', 200);
    fs.appendFileSync(path.join(dir, '1.bru'), `
script:pre-request {
  throw new Error("private-message");
}
`);
    const { code } = await runCli(['run', '--reporter-markdown', 'report.md', '--noproxy'], dir);

    expect(code).toBe(1);
    const report = fs.readFileSync(path.join(dir, 'report.md'), 'utf8');
    expect(report).toContain('| Script error | Error | - |');
    expect(report).not.toContain('private-message');
  }, 30000);

  it('reports failed checks on HTTP 200 and skipped requests without changing the exit code', async () => {
    writeRequest(1, 'Wrong status', 201);
    writeRequest(2, 'Not run', 200);
    const { code } = await runCli(['run', '--format', 'markdown', '--output', 'report.md', '--bail', '--noproxy'], dir);

    expect(code).toBe(1);
    const report = fs.readFileSync(path.join(dir, 'report.md'), 'utf8');
    expect(report).toContain('Requests: 2 total, 0 passed, 1 failed, 0 errors, 1 skipped');
    expect(report).toContain('| Wrong status | Failed | 200 | 0/0 | 0/1 |');
    expect(report).toContain('| Not run | Skipped | - | - | - |');
  }, 30000);
});
