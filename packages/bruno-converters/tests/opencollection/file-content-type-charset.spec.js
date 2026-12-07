import { describe, it, expect } from '@jest/globals';
import { fromOpenCollectionHttpItem, toOpenCollectionHttpItem } from '../../src/opencollection/items/http';

const httpRequest = {
  info: { name: 'Upload CSV', type: 'http', seq: 1 },
  http: { method: 'PUT', url: 'https://example.com/upload' }
};

const brunoRequest = {
  name: 'Upload CSV',
  type: 'http-request',
  seq: 1,
  request: { method: 'PUT', url: 'https://example.com/upload' }
};

describe('OpenCollection HttpItem fileContentTypeCharset', () => {
  it('preserves fileContentTypeCharset: false on fromOpenCollectionHttpItem', () => {
    const item = fromOpenCollectionHttpItem({
      ...httpRequest,
      settings: { fileContentTypeCharset: false }
    });

    expect(item.settings.fileContentTypeCharset).toBe(false);
  });

  it('leaves fileContentTypeCharset unset when missing in OpenCollection settings', () => {
    const item = fromOpenCollectionHttpItem({
      ...httpRequest,
      settings: { encodeUrl: true }
    });

    expect(item.settings).not.toHaveProperty('fileContentTypeCharset');
  });

  it('emits fileContentTypeCharset only when explicitly false in toOpenCollectionHttpItem', () => {
    const exportedFalse = toOpenCollectionHttpItem({
      ...brunoRequest,
      settings: { fileContentTypeCharset: false }
    });
    const exportedTrue = toOpenCollectionHttpItem({
      ...brunoRequest,
      settings: { fileContentTypeCharset: true }
    });

    expect(exportedFalse.settings.fileContentTypeCharset).toBe(false);
    expect(exportedTrue.settings).not.toHaveProperty('fileContentTypeCharset');
  });

  it('round-trips fileContentTypeCharset: false between Bruno and OpenCollection', () => {
    const exported = toOpenCollectionHttpItem({
      ...brunoRequest,
      settings: { encodeUrl: false, fileContentTypeCharset: false }
    });
    const imported = fromOpenCollectionHttpItem(exported);

    expect(imported.settings.fileContentTypeCharset).toBe(false);
  });
});
