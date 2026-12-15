import { resolveHttpVersion, resolveRequestHttpVersion, getCollectionHttpVersion } from '../resolve-http-version';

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

describe('getCollectionHttpVersion (graphql and http settings are independent)', () => {
  const config = { requestSettings: { http: { httpVersion: 'http2' }, graphql: { httpVersion: 'http1' } } };

  it('uses the graphql setting for graphql requests', () => {
    expect(getCollectionHttpVersion(config, 'graphql')).toBe('http1');
  });

  it('uses the http setting for every other request type', () => {
    expect(getCollectionHttpVersion(config, 'http')).toBe('http2');
    expect(getCollectionHttpVersion(config, undefined)).toBe('http2');
  });

  it('graphql on Inherit uses the app preference, not the collection http setting', () => {
    expect(getCollectionHttpVersion({ requestSettings: { http: { httpVersion: 'http2' } } }, 'graphql')).toBeUndefined();
    expect(resolveHttpVersion(getCollectionHttpVersion({ requestSettings: { http: { httpVersion: 'http2' } } }, 'graphql'), 'auto')).toBe('auto');
  });

  it('http on Inherit uses the app preference, not the graphql setting', () => {
    expect(resolveHttpVersion(getCollectionHttpVersion({ requestSettings: { graphql: { httpVersion: 'http1' } } }, 'http'), 'http2')).toBe('http2');
  });

  it('returns undefined when the collection sets nothing', () => {
    expect(getCollectionHttpVersion({}, 'graphql')).toBeUndefined();
    expect(getCollectionHttpVersion(undefined, 'http')).toBeUndefined();
  });

  it('an unknown graphql value falls back to the app preference', () => {
    expect(resolveHttpVersion(getCollectionHttpVersion({ requestSettings: { graphql: { httpVersion: 'http3' } } }, 'graphql'), 'http2')).toBe('http2');
  });
});

describe('resolveRequestHttpVersion (app and CLI)', () => {
  it('NTLM always uses HTTP/1.1, whatever the override, collection or app setting', () => {
    expect(resolveRequestHttpVersion({ usesNtlm: true, collectionHttpVersion: 'http2', fallback: 'auto' })).toBe('http1');
    expect(resolveRequestHttpVersion({ usesNtlm: true, fallback: 'http2' })).toBe('http1');
    expect(resolveRequestHttpVersion({ usesNtlm: true, override: 'http2' })).toBe('http1');
  });

  it('without NTLM: override, then collection, then fallback', () => {
    expect(resolveRequestHttpVersion({ collectionHttpVersion: 'http2', fallback: 'auto' })).toBe('http2');
    expect(resolveRequestHttpVersion({ fallback: 'http2' })).toBe('http2');
    expect(resolveRequestHttpVersion({ override: 'auto', collectionHttpVersion: 'http1', fallback: 'http1' })).toBe('auto');
    expect(resolveRequestHttpVersion({})).toBe('http1');
  });
});
