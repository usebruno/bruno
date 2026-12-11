const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { runCli } = require('./run-cli');
const { createTmpDir, removeTmpDir } = require('./tmp-dir');
const { startTlsFixture, writeCollection } = require('../../../../../e2e/tests/ssl/basic-ssl/fixture');

async function startCliTlsFixture() {
  const server = await startTlsFixture();
  let collectionPath;

  async function close() {
    try {
      await server.close();
    } finally {
      removeTmpDir(collectionPath);
    }
  }

  try {
    collectionPath = createTmpDir('tls');
    writeCollection(collectionPath, server.endpoints, Object.keys(server.endpoints));
  } catch (error) {
    await close();
    throw error;
  }

  async function request(name, flags = []) {
    const previousHits = server.hits[name];
    const reportPath = path.join(collectionPath, 'report.json');
    fs.rmSync(reportPath, { force: true });

    const { code, stdout, stderr } = await runCli([
      'run',
      `${name}.bru`,
      '--noproxy',
      '--reporter-json', reportPath,
      ...flags
    ], collectionPath, {
      env: { NODE_EXTRA_CA_CERTS: server.caPath },
      timeout: 30000
    });

    const diagnostics = [stdout, stderr].join('\n');
    assert.ok(fs.existsSync(reportPath), diagnostics);
    const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
    const { results } = Array.isArray(report) ? report[0] : report;
    assert.equal(results.length, 1, diagnostics);

    return {
      code,
      diagnostics,
      result: results[0],
      requestCount: server.hits[name] - previousHits
    };
  }

  return { request, close, unknownCaPath: server.unknownCaPath };
}

function assertAccepted({ code, diagnostics, result, requestCount }) {
  assert.equal(code, 0, diagnostics);
  assert.equal(result.response.status, 200);
  assert.ok(requestCount > 0, 'The fixture did not receive the request');
}

function assertRejected({ code, diagnostics, result, requestCount }, error) {
  assert.equal(code, 1, diagnostics);
  assert.match(result.error, error, diagnostics);
  assert.equal(requestCount, 0, 'Rejected request reached the HTTP handler');
}

module.exports = { assertAccepted, assertRejected, startCliTlsFixture };
