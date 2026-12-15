import { describe, it, expect } from '@jest/globals';
import { normalizeLineEndings, stripTrailingJsonCommas } from './string';

describe('normalizeLineEndings', () => {
  it('converts CRLF to LF', () => {
    expect(normalizeLineEndings('a\r\nb\r\n')).toBe('a\nb\n');
  });

  it('converts lone CR to LF', () => {
    expect(normalizeLineEndings('a\rb')).toBe('a\nb');
  });

  it('leaves LF and escape-sequence text untouched', () => {
    expect(normalizeLineEndings('a\nb // \\r\\n')).toBe('a\nb // \\r\\n');
  });
});

describe('stripTrailingJsonCommas', () => {
  it('preserves line and column positions after a final variable is commented out', () => {
    expect(stripTrailingJsonCommas('{"id": 1, \r\n  \t}')).toBe('{"id": 1  \r\n  \t}');
  });

  it('leaves bracket and comma sequences inside escaped strings intact', () => {
    const value = 'a",} b,] c\\';
    expect(JSON.parse(stripTrailingJsonCommas('[' + JSON.stringify(value) + ',]'))).toEqual([value]);
  });

  it.each(['[,]', '{,}', '[1,,]', '{"id":,}', '{"a": 1,,}'])('does not repair missing values in %s', (text) => {
    expect(() => JSON.parse(stripTrailingJsonCommas(text))).toThrow(SyntaxError);
  });
});
