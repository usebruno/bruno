import { describe, it, expect } from '@jest/globals';
import { openCollectionToBruno } from '../../src/opencollection/opencollection-to-bruno';

const importMultipartValues = (data) => {
  const bruno = openCollectionToBruno({
    opencollection: '1.0.0',
    info: { name: 'Test' },
    items: [
      {
        info: { name: 'R', type: 'http' },
        http: {
          method: 'POST',
          url: 'https://example.com',
          body: { type: 'multipart-form', data }
        }
      }
    ]
  });

  return bruno.items[0].request.body.multipartForm.map((entry) => entry.value);
};

describe('openCollectionToBruno (import): multipart form file value', () => {
  it('wraps a single file path string in an array', () => {
    expect(importMultipartValues([
      { name: 'file', type: 'file', value: './ok-asset.json' }
    ])).toEqual([['./ok-asset.json']]);
  });

  it('keeps a list of file paths as an array', () => {
    expect(importMultipartValues([
      { name: 'files', type: 'file', value: ['./a.json', './b.json'] }
    ])).toEqual([['./a.json', './b.json']]);
  });

  it('uses an empty array when the file value is empty or missing', () => {
    expect(importMultipartValues([
      { name: 'empty', type: 'file', value: '' },
      { name: 'null', type: 'file', value: null },
      { name: 'missing', type: 'file' },
      { name: 'list', type: 'file', value: [] },
      { name: 'blank entry', type: 'file', value: [''] }
    ])).toEqual([[], [], [], [], []]);
  });

  it('keeps text values as strings', () => {
    expect(importMultipartValues([
      { name: 'text', type: 'text', value: 'hello' },
      { name: 'empty', type: 'text', value: '' }
    ])).toEqual(['hello', '']);
  });
});
