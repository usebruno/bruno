import { describe, it, expect } from '@jest/globals';
import { shouldAddFileContentTypeCharset, stripCharsetFromContentType } from './content-type';

describe('stripCharsetFromContentType', () => {
  it('removes charset parameter appended to mime types', () => {
    expect(stripCharsetFromContentType('text/csv; charset=utf-8')).toBe('text/csv');
    expect(stripCharsetFromContentType('application/json;charset=UTF-8')).toBe('application/json');
    expect(stripCharsetFromContentType('text/plain ; charset="utf-8"')).toBe('text/plain');
  });

  it('preserves non-charset parameters even with quoted semicolons and escaped quotes or backslashes', () => {
    expect(stripCharsetFromContentType('multipart/related; charset=utf-8; boundary="a;b"')).toBe(
      'multipart/related; boundary="a;b"'
    );
    expect(stripCharsetFromContentType('text/plain; note="a\\";"; charset=utf-8')).toBe(
      'text/plain; note="a\\";"'
    );
    expect(stripCharsetFromContentType('text/plain; note="a\\\\"; charset=utf-8')).toBe(
      'text/plain; note="a\\\\"'
    );
    expect(stripCharsetFromContentType('text/plain; format=flowed; charset=latin1')).toBe(
      'text/plain; format=flowed'
    );
  });

  it('preserves custom non-utf-8 charsets when onlyUtf8 is true', () => {
    expect(stripCharsetFromContentType('text/csv; charset=utf-8', { onlyUtf8: true })).toBe('text/csv');
    expect(stripCharsetFromContentType('text/csv; charset="UTF-8"', { onlyUtf8: true })).toBe('text/csv');
    expect(stripCharsetFromContentType('text/csv; charset=iso-8859-1', { onlyUtf8: true })).toBe(
      'text/csv; charset=iso-8859-1'
    );
  });

  it('returns plain media types and empty/non-string inputs cleanly', () => {
    expect(stripCharsetFromContentType('application/octet-stream')).toBe('application/octet-stream');
    expect(stripCharsetFromContentType('')).toBe('');
    expect(stripCharsetFromContentType('   ')).toBe('');
    expect(stripCharsetFromContentType(null)).toBe('');
    expect(stripCharsetFromContentType(undefined)).toBe('');
  });
});

describe('shouldAddFileContentTypeCharset', () => {
  it('defaults to true unless fileContentTypeCharset is explicitly false', () => {
    expect(shouldAddFileContentTypeCharset(undefined)).toBe(true);
    expect(shouldAddFileContentTypeCharset(null)).toBe(true);
    expect(shouldAddFileContentTypeCharset({})).toBe(true);
    expect(shouldAddFileContentTypeCharset({ fileContentTypeCharset: null })).toBe(true);
    expect(shouldAddFileContentTypeCharset({ fileContentTypeCharset: true })).toBe(true);
    expect(shouldAddFileContentTypeCharset({ fileContentTypeCharset: false })).toBe(false);
  });
});
