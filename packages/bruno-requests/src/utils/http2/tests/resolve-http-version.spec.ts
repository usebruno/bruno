import { resolveHttpVersion } from '../resolve-http-version';

describe('resolveHttpVersion (collection > app precedence)', () => {
  it('uses the collection value when it is a concrete mode', () => {
    expect(resolveHttpVersion('http2', 'http1')).toBe('http2');
    expect(resolveHttpVersion('auto', 'http1')).toBe('auto');
    expect(resolveHttpVersion('http1', 'auto')).toBe('http1');
  });

  it('defers to the app fallback when the collection is inherit/unset', () => {
    expect(resolveHttpVersion('inherit', 'auto')).toBe('auto');
    expect(resolveHttpVersion(undefined, 'http2')).toBe('http2');
    expect(resolveHttpVersion(null, 'http1')).toBe('http1');
  });

  it('defaults to http1 when nothing concrete is set', () => {
    expect(resolveHttpVersion()).toBe('http1');
    expect(resolveHttpVersion('inherit')).toBe('http1');
    expect(resolveHttpVersion(null, null)).toBe('http1');
  });

  it('ignores unknown values', () => {
    expect(resolveHttpVersion('http3', 'http2')).toBe('http2');
    expect(resolveHttpVersion('h2', 'bogus')).toBe('http1');
  });
});
