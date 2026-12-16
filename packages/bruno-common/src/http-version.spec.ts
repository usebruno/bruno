import { HttpVersionMode, HTTP_VERSION_MODES, isHttpVersionMode, normalizeHttpVersion } from './http-version';

describe('HTTP version values', () => {
  it('match the OpenCollection schema', () => {
    expect(HTTP_VERSION_MODES).toEqual(['auto', '1.1', '2']);
    expect(isHttpVersionMode('1.1')).toBe(true);
    expect(isHttpVersionMode('http1')).toBe(false);
  });
});

describe('normalizeHttpVersion', () => {
  it('keeps the current values', () => {
    expect(normalizeHttpVersion('auto')).toBe(HttpVersionMode.Auto);
    expect(normalizeHttpVersion('1.1')).toBe(HttpVersionMode.Http1);
    expect(normalizeHttpVersion('2')).toBe(HttpVersionMode.Http2);
  });

  it('reads unquoted YAML numbers, "2.0" and the old names', () => {
    expect(normalizeHttpVersion(1.1)).toBe('1.1');
    expect(normalizeHttpVersion(2)).toBe('2');
    expect(normalizeHttpVersion('2.0')).toBe('2');
    expect(normalizeHttpVersion('http1')).toBe('1.1');
    expect(normalizeHttpVersion('http2')).toBe('2');
  });

  it('returns undefined for anything that is not a version', () => {
    for (const value of ['inherit', '', 'http3', '1', 3, null, undefined, {}]) {
      expect(normalizeHttpVersion(value)).toBeUndefined();
    }
  });
});
