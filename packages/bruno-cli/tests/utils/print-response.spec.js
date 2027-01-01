const { describe, it, expect, afterEach } = require('@jest/globals');
const { Writable } = require('stream');
const chalk = require('chalk');
const {
  toPrintableResponse,
  formatResponse,
  createResponsePrinter,
  redirectConsoleToStderr,
  matchChalkLevelToStderr
} = require('../../src/utils/print-response');

const makeResult = (response = {}, filename = 'users/get-user.bru') => ({
  test: { filename },
  status: 'pass',
  response: {
    status: 200,
    statusText: 'OK',
    httpVersion: '1.1',
    headers: { 'content-type': 'application/json', 'set-cookie': ['a=1', 'b=2'] },
    data: { id: 1 },
    ...response
  }
});

const skippedResult = { test: { filename: 'skipped.bru' }, skipped: true, response: { status: 'skipped', data: null } };
const errorResult = {
  test: { filename: 'broken.bru' },
  status: 'error',
  error: 'connect ECONNREFUSED\nat somewhere',
  response: { status: 'error', data: null }
};

const format = (result, { rawBody, ...options } = {}) =>
  formatResponse(toPrintableResponse(result, { rawBody }), options).toString();

describe('formatResponse', () => {
  it('prints the raw body bytes, not the re-serialised parsed body', () => {
    const raw = '{"id":12345678901234567890,  "name":"x"}';
    expect(format(makeResult({ data: JSON.parse(raw) }), { rawBody: Buffer.from(raw) })).toBe(raw);
  });

  it('passes binary bodies through byte for byte', () => {
    const bytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0xff]);
    const printable = toPrintableResponse(makeResult({ data: bytes.toString('utf-8') }), { rawBody: bytes });
    expect(formatResponse(printable).equals(bytes)).toBe(true);
  });

  it('falls back to the parsed body when the raw bytes are missing', () => {
    expect(format(makeResult({ data: '<p>hi</p>' }))).toBe('<p>hi</p>');
    expect(format(makeResult({ data: { id: 1 } }))).toBe('{\n  "id": 1\n}');
    expect(format(makeResult({ data: null }))).toBe('');
  });

  it('prints a curl-style status line and headers in headers mode', () => {
    expect(format(makeResult(), { mode: 'headers' })).toBe(
      'HTTP/1.1 200 OK\ncontent-type: application/json\nset-cookie: a=1, b=2\n'
    );
    expect(format(makeResult({ httpVersion: '2.0', headers: {} }), { mode: 'headers' })).toBe('HTTP/2 200 OK\n');
  });

  it('prints headers, a blank line and the newline-terminated body in full mode', () => {
    const result = makeResult({ status: 404, statusText: 'Not Found', headers: { a: 'b' } });
    expect(format(result, { mode: 'full', rawBody: Buffer.from('missing') })).toBe('HTTP/1.1 404 Not Found\na: b\n\nmissing\n');
  });

  it('starts each block with the request path when several responses are printed', () => {
    expect(format(makeResult(), { rawBody: Buffer.from('ok'), multiple: true })).toBe('### users/get-user.bru\nok\n');
    expect(format(makeResult(), { rawBody: Buffer.from('ok\n'), multiple: true })).toBe('### users/get-user.bru\nok\n');
  });

  it('marks skipped and errored requests on their separator line, and prints nothing for them alone', () => {
    expect(format(skippedResult, { multiple: true })).toBe('### skipped.bru [skipped]\n');
    expect(format(errorResult, { multiple: true })).toBe('### broken.bru [error: connect ECONNREFUSED]\n');
    expect(format(errorResult)).toBe('');
  });
});

describe('createResponsePrinter', () => {
  const collect = () => {
    const chunks = [];
    return { chunks, write: async (chunk) => chunks.push(chunk.toString()) };
  };

  it('prints a single response on its own, after the run, from a snapshot of the result', async () => {
    const { chunks, write } = collect();
    const printer = createResponsePrinter({ write });
    const result = makeResult({ headers: { a: 'b' } });

    await printer.print(result, { rawBody: Buffer.from('only') });
    // The reporter sanitization mutates the result in place before the run ends
    delete result.response.data;
    expect(chunks).toEqual([]);

    await printer.flush();
    expect(chunks).toEqual(['only']);
  });

  it('switches to separators once a second response is printed, e.g. after bru.setNextRequest()', async () => {
    const { chunks, write } = collect();
    const printer = createResponsePrinter({ write });

    await printer.print(makeResult({}, 'loop.bru'), { rawBody: Buffer.from('1') });
    await printer.print(makeResult({}, 'loop.bru'), { rawBody: Buffer.from('2') });
    await printer.flush();

    expect(chunks.join('')).toBe('### loop.bru\n1\n### loop.bru\n2\n');
  });

  it('uses separators from the start, including for skipped and errored requests, when several were selected', async () => {
    const { chunks, write } = collect();
    const printer = createResponsePrinter({ write, multiple: true });

    await printer.print(makeResult(), { rawBody: Buffer.from('ok') });
    expect(chunks).toEqual(['### users/get-user.bru\nok\n']);

    await printer.print(errorResult);
    await printer.print(skippedResult);
    await printer.flush();
    expect(chunks.slice(1)).toEqual(['### broken.bru [error: connect ECONNREFUSED]\n', '### skipped.bru [skipped]\n']);
  });
});

describe('redirectConsoleToStderr', () => {
  it('sends every stdout-writing console method to the given stream, and can be undone', () => {
    let written = '';
    const stream = new Writable({
      write(chunk, _encoding, callback) {
        written += chunk;
        callback();
      }
    });
    const target = { log: jest.fn(), info: jest.fn(), table: jest.fn(), dir: jest.fn() };
    const originalLog = target.log;

    const restore = redirectConsoleToStderr(target, stream);
    target.log('a');
    target.info('b');
    target.table([{ c: 1 }]);
    target.dir({ d: 1 });

    expect(written).toContain('a\nb\n');
    expect(written).toContain('│ c │');
    expect(written).toContain('{ d: 1 }');
    expect(originalLog).not.toHaveBeenCalled();

    restore();
    expect(target.log).toBe(originalLog);
  });
});

describe('matchChalkLevelToStderr', () => {
  const originalLevel = chalk.level;
  afterEach(() => {
    chalk.level = originalLevel;
  });

  it('takes the colour level from stderr, unless FORCE_COLOR is set', () => {
    matchChalkLevelToStderr({ isTTY: true, getColorDepth: () => 8 }, {});
    expect(chalk.level).toBe(2);
    matchChalkLevelToStderr({ isTTY: false }, {});
    expect(chalk.level).toBe(0);
    matchChalkLevelToStderr({ isTTY: true, getColorDepth: () => 24 }, { FORCE_COLOR: '0' });
    expect(chalk.level).toBe(0);
  });
});
