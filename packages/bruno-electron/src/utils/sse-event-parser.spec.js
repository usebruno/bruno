const { createSseEventParser } = require('./sse-event-parser');

const parseAll = (chunks) => {
  const parser = createSseEventParser();
  const events = chunks.flatMap((chunk) => parser.parse(Buffer.from(chunk)));
  return [...events, ...parser.end()];
};

describe('createSseEventParser', () => {
  it('reads one event per blank-line-terminated block', () => {
    expect(parseAll(['data: first\n\ndata: second\n\n'])).toEqual([
      { data: 'first' },
      { data: 'second' }
    ]);
  });

  it('joins multiple data lines with a newline', () => {
    expect(parseAll(['data: {\ndata:   "a": 1\ndata: }\n\n'])).toEqual([{ data: '{\n  "a": 1\n}' }]);
  });

  it('removes only one space after the colon', () => {
    expect(parseAll(['data:no-space\n\ndata:  two-spaces\n\n'])).toEqual([
      { data: 'no-space' },
      { data: ' two-spaces' }
    ]);
  });

  it('joins an event split across chunks', () => {
    expect(parseAll(['event: sta', 'tus\ndata: {"ok"', ':true}\n', '\n'])).toEqual([{ data: '{"ok":true}' }]);
  });

  it('handles CRLF line breaks, including a CRLF split across chunks', () => {
    expect(parseAll(['data: a\r', '\n\r\ndata: b\r\n\r\n'])).toEqual([
      { data: 'a' },
      { data: 'b' }
    ]);
  });

  it('handles CR-only line breaks', () => {
    expect(parseAll(['data: a\r\rdata: b\r\r'])).toEqual([
      { data: 'a' },
      { data: 'b' }
    ]);
  });

  it('returns a CR-terminated event without waiting for the next chunk', () => {
    const parser = createSseEventParser();
    expect(parser.parse(Buffer.from('data: a\r\r'))).toEqual([{ data: 'a' }]);
  });

  it('joins one long line sent across many chunks', () => {
    const value = 'x'.repeat(1000);
    const chunks = ['data: ', ...value.match(/.{1,10}/g), '\n\n'];
    expect(parseAll(chunks)).toEqual([{ data: value }]);
  });

  it('decodes a multi-byte character split across chunks', () => {
    const bytes = Buffer.from('data: é\n\n');
    const splitAt = bytes.indexOf(0xc3) + 1;
    const parser = createSseEventParser();
    const events = [...parser.parse(bytes.subarray(0, splitAt)), ...parser.parse(bytes.subarray(splitAt))];
    expect(events).toEqual([{ data: 'é' }]);
  });

  it('ignores comments and blocks without data', () => {
    expect(parseAll([': keep-alive\n\nevent: empty\n\nid: 1\ndata: real\n\n'])).toEqual([{ data: 'real' }]);
  });

  it('strips a leading byte order mark', () => {
    expect(parseAll(['﻿data: first\n\n'])).toEqual([{ data: 'first' }]);
  });

  it('returns a last event that was not terminated before the stream ended', () => {
    const parser = createSseEventParser();
    expect(parser.parse(Buffer.from('data: done'))).toEqual([]);
    expect(parser.end()).toEqual([{ data: 'done' }]);
  });
});
