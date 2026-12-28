import { HttpVersionMode } from '@usebruno/common';
import { resolveHttpVersion, resolveRequestHttpVersion, getCollectionHttpVersion, resolveHttpVersionSource, getHttpVersionError } from '../resolve-http-version';

describe('resolveHttpVersion (collection > app precedence)', () => {
  it('uses the collection value when it is a concrete mode', () => {
    expect(resolveHttpVersion('2', '1.1')).toBe('2');
    expect(resolveHttpVersion('auto', '1.1')).toBe('auto');
    expect(resolveHttpVersion('1.1', 'auto')).toBe('1.1');
  });

  it('defers to the app fallback when the collection is inherit/unset', () => {
    expect(resolveHttpVersion('inherit', 'auto')).toBe('auto');
    expect(resolveHttpVersion(undefined, '2')).toBe('2');
    expect(resolveHttpVersion(null, '1.1')).toBe('1.1');
  });

  it('defaults to HTTP/1.1 when nothing concrete is set', () => {
    expect(resolveHttpVersion()).toBe('1.1');
    expect(resolveHttpVersion('inherit')).toBe('1.1');
    expect(resolveHttpVersion(null, null)).toBe('1.1');
  });

  it('ignores unknown values', () => {
    expect(resolveHttpVersion('http3', '2')).toBe('2');
    expect(resolveHttpVersion('h2', 'bogus')).toBe('1.1');
  });
});

describe('getCollectionHttpVersion (graphql and http settings are independent)', () => {
  const config = { requestSettings: { http: { httpVersion: '2' }, graphql: { httpVersion: '1.1' } } };

  it('uses the graphql setting for graphql requests', () => {
    expect(getCollectionHttpVersion(config, 'graphql')).toBe('1.1');
  });

  it('uses the http setting for every other request type', () => {
    expect(getCollectionHttpVersion(config, 'http')).toBe('2');
    expect(getCollectionHttpVersion(config, undefined)).toBe('2');
  });

  it('graphql on Inherit uses the app preference, not the collection http setting', () => {
    expect(getCollectionHttpVersion({ requestSettings: { http: { httpVersion: '2' } } }, 'graphql')).toBeUndefined();
    expect(resolveHttpVersion(getCollectionHttpVersion({ requestSettings: { http: { httpVersion: '2' } } }, 'graphql'), 'auto')).toBe('auto');
  });

  it('http on Inherit uses the app preference, not the graphql setting', () => {
    expect(resolveHttpVersion(getCollectionHttpVersion({ requestSettings: { graphql: { httpVersion: '1.1' } } }, 'http'), '2')).toBe('2');
  });

  it('returns undefined when the collection sets nothing', () => {
    expect(getCollectionHttpVersion({}, 'graphql')).toBeUndefined();
    expect(getCollectionHttpVersion(undefined, 'http')).toBeUndefined();
  });

  it('an unknown graphql value falls back to the app preference', () => {
    expect(resolveHttpVersion(getCollectionHttpVersion({ requestSettings: { graphql: { httpVersion: 'http3' } } }, 'graphql'), '2')).toBe('2');
  });
});

describe('resolveRequestHttpVersion (app and CLI)', () => {
  it('NTLM always uses HTTP/1.1, whatever the override, collection or app setting', () => {
    expect(resolveRequestHttpVersion({ usesNtlm: true, collectionHttpVersion: '2', fallback: 'auto' })).toBe('1.1');
    expect(resolveRequestHttpVersion({ usesNtlm: true, fallback: '2' })).toBe('1.1');
    expect(resolveRequestHttpVersion({ usesNtlm: true, override: '2' })).toBe('1.1');
  });

  it('without NTLM: override, then collection, then fallback', () => {
    expect(resolveRequestHttpVersion({ collectionHttpVersion: '2', fallback: 'auto' })).toBe('2');
    expect(resolveRequestHttpVersion({ fallback: '2' })).toBe('2');
    expect(resolveRequestHttpVersion({ override: 'auto', collectionHttpVersion: '1.1', fallback: '1.1' })).toBe('auto');
    expect(resolveRequestHttpVersion({})).toBe('1.1');
  });
});

describe('where the HTTP version comes from', () => {
  it('credits the collection only when its setting is a version', () => {
    expect(resolveHttpVersionSource('2')).toBe('collection');
    expect(resolveHttpVersionSource(undefined)).toBe('app');
    expect(resolveHttpVersionSource('inherit')).toBe('app');
  });
});

describe('which setting to change when the server does not support HTTP/2', () => {
  const sentWith = (mode: HttpVersionMode, collectionHttpVersion?: string) => ({ mode, source: resolveHttpVersionSource(collectionHttpVersion) });
  const unsupported = { code: 'ERR_HTTP2_NOT_SUPPORTED' };

  it('names the setting that chose HTTP/2', () => {
    expect(getHttpVersionError(sentWith(HttpVersionMode.Http2, '2'), unsupported)).toEqual({ source: 'collection' });
    expect(getHttpVersionError(sentWith(HttpVersionMode.Http2, undefined), { code: 'ERR_HTTP2_PROTOCOL_ERROR' })).toEqual({ source: 'app' });
  });

  it('is undefined when the request was not sent over forced HTTP/2', () => {
    // Auto, HTTP/1.1, and NTLM (always HTTP/1.1, whatever the setting)
    expect(getHttpVersionError(sentWith(HttpVersionMode.Auto, 'auto'), { code: 'ERR_HTTP2_HTTP_1_1_REQUIRED' })).toBeUndefined();
    expect(getHttpVersionError(sentWith(HttpVersionMode.Http1, '2'), unsupported)).toBeUndefined();
    expect(getHttpVersionError(undefined, unsupported)).toBeUndefined();
  });

  it('is undefined for other errors', () => {
    expect(getHttpVersionError(sentWith(HttpVersionMode.Http2, '2'), { code: 'ECONNREFUSED' })).toBeUndefined();
    expect(getHttpVersionError(sentWith(HttpVersionMode.Http2, '2'), null)).toBeUndefined();
  });
});
