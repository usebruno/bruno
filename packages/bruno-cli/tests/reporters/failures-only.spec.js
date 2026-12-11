const { describe, it, expect } = require('@jest/globals');
const { filterFailedResults } = require('../../src/reporters/failures-only');

describe('filterFailedResults', () => {
  it('keeps failing checks across all four stages without modifying the full report', () => {
    const passing = { status: 'pass', description: 'passed' };
    const failing = { status: 'fail', description: 'failed', error: 'unexpected result' };
    const fields = ['assertionResults', 'testResults', 'preRequestTestResults', 'postResponseTestResults'];
    const result = { name: 'mixed', status: 'pass' };
    for (const field of fields) result[field] = [passing, failing];
    const original = JSON.stringify(result);
    const filtered = filterFailedResults([result]);

    expect(filtered.length).toBe(1);
    for (const field of fields) expect(filtered[0][field]).toEqual([failing]);
    expect(JSON.stringify(result)).toBe(original);
  });

  it('excludes passing, skipped and empty results', () => {
    expect(filterFailedResults([
      { status: 'pass', testResults: [{ status: 'pass' }] },
      { status: 'skipped', skipped: true, error: 'bail' },
      { status: 'pass' }
    ])).toEqual([]);
    expect(filterFailedResults([])).toEqual([]);
  });

  it('keeps request errors and explicit failure statuses without test details', () => {
    const error = { name: 'timeout', status: 'error', error: 'timeout' };
    const failure = { name: 'failed request', status: 'fail' };
    const legacy = { name: 'legacy error', error: 'network failure' };
    expect(filterFailedResults([error, failure, legacy])).toEqual([error, failure, legacy]);
  });

  it('retains script errors and failed checks completed before a skip', () => {
    const scriptError = { status: 'fail', isScriptError: true, description: 'script error' };
    const failing = { status: 'fail' };
    const results = [
      { status: 'pass', testResults: [scriptError] },
      { status: 'skipped', preRequestTestResults: [failing] }
    ];
    expect(filterFailedResults(results)).toEqual(results);
  });
});
