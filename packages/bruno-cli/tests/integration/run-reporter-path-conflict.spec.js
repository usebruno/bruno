const { describe, it, expect, beforeEach, afterEach } = require('@jest/globals');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');
const { EXIT_STATUS } = require('../../src/constants');

const CLI_BIN = path.resolve(__dirname, '..', '..', 'bin', 'bru.js');

describe('CLI run - conflicting report paths', () => {
  let tmpDir;
  let server;
  let requestCount;

  beforeEach(async () => {
    tmpDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'bru-reporter-conflict-')));
    requestCount = 0;
    server = http.createServer((_req, res) => {
      requestCount++;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{"ok":true}');
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

    fs.writeFileSync(path.join(tmpDir, 'bruno.json'), JSON.stringify({
      version: '1', name: 'reporter-conflict', type: 'collection'
    }));
    fs.writeFileSync(path.join(tmpDir, 'ping.bru'), `meta {
  name: ping
  type: http
  seq: 1
}

get {
  url: http://127.0.0.1:${server.address().port}/ping
  body: none
  auth: none
}
`);
  });

  afterEach(async () => {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const runCli = (args) => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [CLI_BIN, 'run', 'ping.bru', '--noproxy', ...args], {
      cwd: tmpDir,
      env: { ...process.env }
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, stdout, stderr }));
  });

  it('rejects aliased output paths before executing requests or overwriting a file', async () => {
    const destination = path.join(tmpDir, 'report.out');
    fs.writeFileSync(destination, 'existing report');
    const result = await runCli(['--reporter-html', 'report.out', '--reporter-json', destination]);

    expect(result.code).toBe(EXIT_STATUS.ERROR_INCORRECT_OUTPUT_FORMAT);
    expect(result.stderr).toContain('same output path');
    expect(result.stderr).toContain('html');
    expect(result.stderr).toContain('json');
    expect(requestCount).toBe(0);
    expect(fs.readFileSync(destination, 'utf8')).toBe('existing report');
  }, 60_000);

  it('writes distinct reports and preserves explicit same-format option precedence', async () => {
    const result = await runCli([
      '--output', 'report.html', '--format', 'json',
      '--reporter-json', 'report.json', '--reporter-html', 'report.html'
    ]);

    expect(result.code).toBe(0);
    expect(requestCount).toBe(1);
    expect(JSON.parse(fs.readFileSync(path.join(tmpDir, 'report.json'), 'utf8'))).toHaveProperty('results');
    expect(fs.readFileSync(path.join(tmpDir, 'report.html'), 'utf8')).toMatch(/<!DOCTYPE html|<html/i);
  }, 60_000);
});
