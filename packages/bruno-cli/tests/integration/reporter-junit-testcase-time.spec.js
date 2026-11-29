const { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } = require('@jest/globals');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { runCli } = require('./helpers/run-cli');
const { createTmpDir, removeTmpDir } = require('./helpers/tmp-dir');

const RUN_TIMEOUT = 20000;

const writeFixtureFile = (filePath, content) => {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content);
};

const getTagTimes = (xml, tagName) => {
  const tagPattern = new RegExp(`<${tagName}\\b[^>]*\\btime="([^"]+)"`, 'g');
  return [...xml.matchAll(tagPattern)].map((match) => Number(match[1]));
};

describe('--reporter-junit-testcase-time', () => {
  let server;
  let baseUrl;
  let workDir;

  beforeAll(async () => {
    server = http.createServer((_req, res) => {
      setTimeout(() => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
      }, 30);
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  beforeEach(() => {
    workDir = createTmpDir('junit-testcase-time');
    writeFixtureFile(
      path.join(workDir, 'bruno.json'),
      JSON.stringify({ version: '1', name: 'junit-testcase-time', type: 'collection' }, null, 2) + '\n'
    );
    writeFixtureFile(path.join(workDir, 'collection.bru'), 'meta {\n  name: junit-testcase-time\n  seq: 1\n}\n');
    writeFixtureFile(
      path.join(workDir, 'request.bru'),
      `meta {
  name: timed request
  type: http
  seq: 1
}

get {
  url: {{host}}/ping
  body: none
  auth: none
}

tests {
  test("first test", function() {
    expect(res.getStatus()).to.equal(200);
  });

  test("second test", function() {
    expect(res.getStatus()).to.equal(200);
  });
}
`
    );
  });

  afterEach(() => {
    removeTmpDir(workDir);
    workDir = null;
  });

  const runAndReadReport = async (testcaseTime) => {
    const args = [
      'run',
      'request.bru',
      '--env-var',
      `host=${baseUrl}`,
      '--noproxy',
      '--reporter-junit',
      'results.xml'
    ];

    if (testcaseTime) {
      args.push('--reporter-junit-testcase-time', testcaseTime);
    }

    const result = await runCli(args, workDir);
    if (result.code !== 0) {
      throw new Error(
        `CLI exited with code ${result.code}.\n--- stdout ---\n${result.stdout}\n--- stderr ---\n${result.stderr}`
      );
    }

    return fs.readFileSync(path.join(workDir, 'results.xml'), 'utf8');
  };

  const expectRequestTime = (xml) => {
    const [suiteTime] = getTagTimes(xml, 'testsuite');
    const testcaseTimes = getTagTimes(xml, 'testcase');

    expect(testcaseTimes).toHaveLength(2);
    expect(suiteTime).toBeGreaterThan(0);
    expect(testcaseTimes).toEqual([suiteTime, suiteTime]);
  };

  const expectSplitTime = (xml) => {
    const [suiteTime] = getTagTimes(xml, 'testsuite');
    const testcaseTimes = getTagTimes(xml, 'testcase');

    expect(testcaseTimes).toHaveLength(2);
    expect(suiteTime).toBeGreaterThan(0);
    testcaseTimes.forEach((testcaseTime) => expect(testcaseTime).toBeLessThan(suiteTime));
    expect(testcaseTimes.reduce((total, testcaseTime) => total + testcaseTime, 0)).toBeCloseTo(suiteTime, 2);
  };

  it('uses the total request time for every testcase in request mode', async () => {
    const xml = await runAndReadReport('request');

    expectRequestTime(xml);
  }, RUN_TIMEOUT);

  it('splits the total request time between testcases in split mode', async () => {
    const xml = await runAndReadReport('split');

    expectSplitTime(xml);
  }, RUN_TIMEOUT);

  it('defaults to split mode when the flag is omitted', async () => {
    const xml = await runAndReadReport();

    expectSplitTime(xml);
  }, RUN_TIMEOUT);

  it('rejects an invalid testcase time mode', async () => {
    const result = await runCli(
      [
        'run',
        'request.bru',
        '--reporter-junit',
        'results.xml',
        '--reporter-junit-testcase-time',
        'invalid'
      ],
      workDir
    );

    expect(result.code).not.toBe(0);
    expect(`${result.stdout}\n${result.stderr}`).toContain('Invalid values:');
    expect(fs.existsSync(path.join(workDir, 'results.xml'))).toBe(false);
  }, RUN_TIMEOUT);
});
