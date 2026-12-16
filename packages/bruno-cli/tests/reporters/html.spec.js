const { describe, it, expect } = require('@jest/globals');
const fs = require('fs');
const os = require('os');
const path = require('path');
const makeHtmlOutput = require('../../src/reporters/html');
const { CLI_VERSION } = require('../../src/constants');

describe('makeHtmlOutput', () => {
  let dir;
  let output;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bruno-html-'));
    output = path.join(dir, 'report.html');
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  });

  const readReport = () => {
    const html = fs.readFileSync(output, 'utf8');
    const payload = html.match(/const rawResults = ([\s\S]*?);\s*\n\s*const res = computed/)[1];
    return JSON.parse(payload);
  };

  it('writes the environment, CLI version and run times', async () => {
    const metadata = {
      environment: 'production',
      runStartTime: '2024-01-15T14:30:40.000Z',
      runCompletionTime: '2024-01-15T14:30:45.123Z'
    };
    await makeHtmlOutput({ results: [], summary: { totalRequests: 0 } }, output, metadata);

    expect(readReport()).toMatchObject({
      ...metadata,
      version: `v${CLI_VERSION}`,
      results: [{ iterationIndex: 0, results: [], summary: { totalRequests: 0 } }]
    });
  });

  it('defaults the environment to null', async () => {
    await makeHtmlOutput([], output);
    expect(readReport()).toMatchObject({ environment: null, results: [] });
  });

  it('overwrites a previous report even when the new run has no summary', async () => {
    fs.writeFileSync(output, 'old report'.repeat(20000));
    const data = '雪'.repeat(24000);
    await makeHtmlOutput({ results: [{ response: { data } }] }, output);

    const [iteration] = readReport().results;
    expect(iteration).not.toHaveProperty('summary');
    expect(iteration.results[0].response.data).toBe(data);
    expect(fs.readFileSync(output, 'utf8')).not.toContain('old report');
  });

  it.each([true, false])('discards a partial report on serialization failure (existing file: %s)', async (existing) => {
    if (existing) fs.writeFileSync(output, 'previous report');
    const circular = {};
    circular.self = circular;
    const results = [{ response: { data: 'ok' } }, { response: { data: circular } }];

    await expect(makeHtmlOutput({ results }, output)).rejects.toThrow(/circular/i);

    expect(fs.readdirSync(dir)).toEqual(existing ? ['report.html'] : []);
    if (existing) expect(fs.readFileSync(output, 'utf8')).toBe('previous report');
  });

  it('writes each result before serializing the next one', async () => {
    const results = [
      { response: { data: 'first response' } },
      {
        response: {
          data: {
            toJSON() {
              expect(fs.readFileSync(output, 'utf8')).toContain('first response');
              return 'second response';
            }
          }
        }
      }
    ];

    await makeHtmlOutput({ results, summary: { totalRequests: 2 } }, output);
    expect(readReport().results[0].results.map((result) => result.response.data)).toEqual([
      'first response',
      'second response'
    ]);
  });
});
