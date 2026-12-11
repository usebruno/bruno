import { describe, it, expect } from '@jest/globals';
import { brunoToOpenCollection } from '../../src/opencollection/bruno-to-opencollection';
import { openCollectionToBruno } from '../../src/opencollection/opencollection-to-bruno';

describe('opencollection: collectionSync.sourceUrl', () => {
  const sourceUrl = 'https://example.com/collection.yml';

  it('writes the source URL under extensions.bruno.collectionSync on export', () => {
    const oc = brunoToOpenCollection({ name: 'API', brunoConfig: { collectionSync: { sourceUrl } }, items: [] });
    expect(oc.extensions?.bruno?.collectionSync).toEqual({ sourceUrl });
  });

  it('writes nothing without a source URL', () => {
    const oc = brunoToOpenCollection({ name: 'API', brunoConfig: {}, items: [] });
    expect(oc.extensions?.bruno?.collectionSync).toBeUndefined();
  });

  it('reads the source URL back on import', () => {
    const { brunoConfig } = openCollectionToBruno(brunoToOpenCollection({ name: 'API', brunoConfig: { collectionSync: { sourceUrl } }, items: [] }));
    expect(brunoConfig.collectionSync).toEqual({ sourceUrl });
  });

  it('ignores a source URL that is not a string', () => {
    const { brunoConfig } = openCollectionToBruno({
      opencollection: '1.0.0',
      info: { name: 'API' },
      extensions: { bruno: { collectionSync: { sourceUrl: 42 } } }
    });
    expect(brunoConfig.collectionSync).toBeUndefined();
  });
});
