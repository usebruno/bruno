import { describe, it, expect } from '@jest/globals';
import { brunoToOpenCollection } from '../../src/opencollection/bruno-to-opencollection';
import { openCollectionToBruno } from '../../src/opencollection/opencollection-to-bruno';

describe('brunoToOpenCollection (export): http versions', () => {
  it('writes the http version to request.settings.http only', () => {
    const oc = brunoToOpenCollection({ name: 'API', brunoConfig: { requestSettings: { http: { httpVersion: 'http2' } } }, items: [] });
    expect(oc.request?.settings).toEqual({ http: { httpVersion: 'http2' } });
    expect(oc.extensions?.bruno?.http).toBeUndefined();
  });

  it('writes a separate graphql version to request.settings.graphql', () => {
    const oc = brunoToOpenCollection({ name: 'API', brunoConfig: { requestSettings: { http: { httpVersion: 'auto' }, graphql: { httpVersion: 'http1' } } }, items: [] });
    expect(oc.request?.settings).toEqual({ http: { httpVersion: 'auto' }, graphql: { httpVersion: 'http1' } });
  });

  it('keeps the other request defaults next to the settings', () => {
    const oc = brunoToOpenCollection({
      name: 'API',
      brunoConfig: { requestSettings: { http: { httpVersion: 'auto' } } },
      root: { request: { headers: [{ uid: 'h1', name: 'x-team', value: 'api', enabled: true }] } },
      items: []
    });
    expect(oc.request?.headers?.[0]?.name).toBe('x-team');
    expect(oc.request?.settings?.http?.httpVersion).toBe('auto');
  });

  it('writes the graphql version when the http version is inherited', () => {
    const oc = brunoToOpenCollection({ name: 'API', brunoConfig: { requestSettings: { graphql: { httpVersion: 'http1' } } }, items: [] });
    expect(oc.request?.settings).toEqual({ graphql: { httpVersion: 'http1' } });
  });

  it('writes no request block when no version is set', () => {
    const oc = brunoToOpenCollection({ name: 'API', brunoConfig: {}, items: [] });
    expect(oc.request).toBeUndefined();
  });
});

describe('openCollectionToBruno (import): http versions', () => {
  it('reads the http and graphql slots independently', () => {
    const { brunoConfig } = openCollectionToBruno({
      opencollection: '1.0.0',
      info: { name: 'API' },
      request: { settings: { http: { httpVersion: 'http2' }, graphql: { httpVersion: 'http1' } } }
    });
    expect(brunoConfig.requestSettings?.http?.httpVersion).toBe('http2');
    expect(brunoConfig.requestSettings?.graphql?.httpVersion).toBe('http1');
  });

  it('leaves graphql unset (Inherit) when only the http slot is present', () => {
    const { brunoConfig } = openCollectionToBruno({
      opencollection: '1.0.0',
      info: { name: 'API' },
      request: { settings: { http: { httpVersion: 'auto' } } }
    });
    expect(brunoConfig.requestSettings?.http?.httpVersion).toBe('auto');
    expect(brunoConfig.requestSettings?.graphql).toBeUndefined();
  });

  it('treats an explicit inherit like a missing setting', () => {
    const { brunoConfig } = openCollectionToBruno({
      opencollection: '1.0.0',
      info: { name: 'API' },
      request: { settings: { http: { httpVersion: 'inherit' }, graphql: { httpVersion: 'inherit' } } }
    });
    expect(brunoConfig.requestSettings).toBeUndefined();
  });

  it('leaves both unset when no settings are present', () => {
    const { brunoConfig } = openCollectionToBruno({ opencollection: '1.0.0', info: { name: 'API' } });
    expect(brunoConfig.requestSettings).toBeUndefined();
  });
});

describe('http versions: export then import keeps them the same', () => {
  ['http1', 'http2', 'auto'].forEach((version) => {
    it(`preserves "${version}" for http and graphql across a round trip`, () => {
      const oc = brunoToOpenCollection({ name: 'API', brunoConfig: { requestSettings: { http: { httpVersion: version }, graphql: { httpVersion: version } } }, items: [] });
      const { brunoConfig } = openCollectionToBruno(oc);
      expect(brunoConfig.requestSettings?.http?.httpVersion).toBe(version);
      expect(brunoConfig.requestSettings?.graphql?.httpVersion).toBe(version);
    });
  });
});
