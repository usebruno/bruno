import { getHttpVersionError } from './index';

const failed = (errorCode, type = 'http-request') => ({ type, response: { error: 'x', errorCode } });
const collectionWith = (requestSettings) => ({ brunoConfig: { requestSettings } });

describe('getHttpVersionError', () => {
  it('server without HTTP/2, version from the app preference', () => {
    expect(getHttpVersionError(failed('ERR_HTTP2_NOT_SUPPORTED'), collectionWith(), '2')).toEqual({ source: 'app' });
  });

  it('server without HTTP/2, version from the collection setting of the request type', () => {
    const collection = collectionWith({ http: { httpVersion: '2' }, graphql: { httpVersion: '2' } });
    expect(getHttpVersionError(failed('ERR_HTTP2_PROTOCOL_ERROR'), collection, 'auto')).toMatchObject({ source: 'collection' });
    expect(getHttpVersionError(failed('ERR_HTTP2_HTTP_1_1_REQUIRED', 'graphql-request'), collection, 'auto')).toMatchObject({ source: 'collection' });
  });

  it('uses the unsaved collection setting', () => {
    const collection = { brunoConfig: {}, draft: { brunoConfig: { requestSettings: { http: { httpVersion: '2' } } } } };
    expect(getHttpVersionError(failed('ERR_H2_NOT_NEGOTIATED'), collection, '1.1')).toMatchObject({ source: 'collection' });
  });

  it('server without HTTP/2: nothing when the request did not use HTTP/2', () => {
    expect(getHttpVersionError(failed('ERR_HTTP2_HTTP_1_1_REQUIRED'), collectionWith(), 'auto')).toBeNull();
    expect(getHttpVersionError(failed('ERR_HTTP2_NOT_SUPPORTED'), collectionWith({ http: { httpVersion: 'auto' } }), '2')).toBeNull();
    expect(getHttpVersionError(failed('ERR_HTTP2_NOT_SUPPORTED', 'graphql-request'), collectionWith({ http: { httpVersion: '2' } }), '1.1')).toBeNull();
  });

  it('nothing for other errors', () => {
    expect(getHttpVersionError(failed('ECONNREFUSED'), collectionWith(), '2')).toBeNull();
    expect(getHttpVersionError({ type: 'http-request', response: { error: 'x' } }, collectionWith(), '2')).toBeNull();
  });
});
