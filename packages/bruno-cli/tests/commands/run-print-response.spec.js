const { describe, it, expect, beforeEach, afterEach } = require('@jest/globals');
const fs = require('fs');
const os = require('os');
const path = require('path');

jest.mock('../../src/runner/run-single-request', () => ({ runSingleRequest: jest.fn() }));

const { runSingleRequest } = require('../../src/runner/run-single-request');
const { handler } = require('../../src/commands/run');

// Spacing and a number above 2^53 that a parse/re-serialise round trip would both change
const RAW_JSON = '{"id":12345678901234567890,   "ok":true}';

const requestFile = (name, seq) => `meta {\n  name: ${name}\n  type: http\n  seq: ${seq}\n}\n\nget {\n  url: http://localhost/${name}\n  body: none\n  auth: none\n}\n`;

const passResult = (filename, rawBody) => ({
  test: { filename },
  request: { method: 'GET', url: `http://localhost/${filename}`, headers: {}, data: null },
  response: {
    status: 200,
    statusText: 'OK',
    headers: { 'content-type': 'application/json' },
    data: JSON.parse(rawBody),
    responseTime: 1
  },
  error: null,
  status: 'pass',
  assertionResults: [],
  testResults: [{ status: 'pass', description: 'ok' }],
  preRequestTestResults: [],
  postResponseTestResults: [],
  rawResponseBody: Buffer.from(rawBody)
});

describe('run --print-response', () => {
  let tmpDir;
  let cwd;
  let stdout;
  let stderr;

  beforeEach(() => {
    cwd = process.cwd();
    tmpDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'bru-run-print-response-')));
    fs.writeFileSync(path.join(tmpDir, 'bruno.json'), JSON.stringify({ version: '1', name: 'c', type: 'collection' }));
    fs.writeFileSync(path.join(tmpDir, 'a.bru'), requestFile('a', 1));
    fs.writeFileSync(path.join(tmpDir, 'b.bru'), requestFile('b', 2));
    process.chdir(tmpDir);

    stdout = '';
    stderr = '';
    const capture = (append) => (chunk, encoding, callback) => {
      append(chunk.toString());
      [encoding, callback].find((arg) => typeof arg === 'function')?.();
      return true;
    };
    jest.spyOn(process.stdout, 'write').mockImplementation(capture((s) => (stdout += s)));
    jest.spyOn(process.stderr, 'write').mockImplementation(capture((s) => (stderr += s)));
    jest.spyOn(process, 'exit').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
    runSingleRequest.mockReset();
    process.chdir(cwd);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const run = (argv) => handler({ format: 'json', sandbox: 'developer', noproxy: true, printResponse: true, ...argv });

  it('prints only the raw body to stdout and keeps it out of, but the parsed body in, the report', async () => {
    runSingleRequest.mockResolvedValue(passResult('a.bru', RAW_JSON));
    const reportPath = path.join(tmpDir, 'report.json');

    await run({ paths: ['a.bru'], reporterJson: reportPath, reporterSkipResponseBody: false });

    expect(stdout).toBe(RAW_JSON);
    expect(stderr).toContain('Wrote json results to');

    const [result] = JSON.parse(fs.readFileSync(reportPath, 'utf8')).results;
    expect(result.response.data).toEqual({ id: 12345678901234567890, ok: true });
    expect(result).not.toHaveProperty('rawResponseBody');
  });

  it('prints the body even when the reporter skips it', async () => {
    runSingleRequest.mockResolvedValue(passResult('a.bru', RAW_JSON));
    const reportPath = path.join(tmpDir, 'report.json');

    await run({ paths: ['a.bru'], reporterJson: reportPath, reporterSkipBody: true });

    expect(stdout).toBe(RAW_JSON);
    expect(JSON.parse(fs.readFileSync(reportPath, 'utf8')).results[0].response).not.toHaveProperty('data');
  });

  it('separates every selected request by path, marking the ones without a response', async () => {
    runSingleRequest
      .mockResolvedValueOnce(passResult('a.bru', '{"a":1}'))
      .mockResolvedValueOnce({
        ...passResult('b.bru', '{}'),
        response: { status: 'error', data: null, responseTime: 0 },
        status: 'error',
        error: 'boom',
        rawResponseBody: undefined
      });

    await run({ paths: ['a.bru', 'b.bru'] });

    expect(stdout).toBe('### a.bru\n{"a":1}\n### b.bru [error: boom]\n');
  });

  it('marks the requests that --bail skipped', async () => {
    runSingleRequest.mockResolvedValueOnce({
      ...passResult('a.bru', '{"a":1}'),
      testResults: [{ status: 'fail', description: 'nope' }]
    });

    await run({ paths: ['a.bru', 'b.bru'], bail: true });

    expect(runSingleRequest).toHaveBeenCalledTimes(1);
    expect(stdout).toBe('### a.bru\n{"a":1}\n### b.bru [skipped]\n');
  });

  it('marks the requests that bru.runner.stopExecution() skipped', async () => {
    runSingleRequest.mockResolvedValueOnce({ ...passResult('a.bru', '{"a":1}'), shouldStopRunnerExecution: true });

    await run({ paths: ['a.bru', 'b.bru'] });

    expect(runSingleRequest).toHaveBeenCalledTimes(1);
    expect(stdout).toBe('### a.bru\n{"a":1}\n### b.bru [skipped]\n');
  });

  describe('files that could not be parsed', () => {
    beforeEach(() => {
      global.brunoSkippedFiles = [];
      fs.writeFileSync(path.join(tmpDir, 'c.bru'), 'meta {\n  name: c\n');
    });

    afterEach(() => {
      delete global.brunoSkippedFiles;
    });

    it('marks them when they are part of the selection', async () => {
      fs.rmSync(path.join(tmpDir, 'b.bru'));
      runSingleRequest.mockResolvedValueOnce(passResult('a.bru', '{"a":1}'));

      await run({ paths: [] });

      expect(runSingleRequest).toHaveBeenCalledTimes(1);
      expect(stdout).toBe('### a.bru\n{"a":1}\n### c.bru [skipped]\n');
    });

    it('marks them when their name starts with ".."', async () => {
      fs.rmSync(path.join(tmpDir, 'b.bru'));
      fs.renameSync(path.join(tmpDir, 'c.bru'), path.join(tmpDir, '..broken.bru'));
      runSingleRequest.mockResolvedValueOnce(passResult('a.bru', '{"a":1}'));

      await run({ paths: [] });

      expect(stdout).toBe('### a.bru\n{"a":1}\n### ..broken.bru [skipped]\n');
    });

    it('leaves them out when they were not selected', async () => {
      runSingleRequest.mockResolvedValueOnce(passResult('a.bru', RAW_JSON));

      await run({ paths: ['a.bru'] });

      expect(stdout).toBe(RAW_JSON);
    });
  });
});
