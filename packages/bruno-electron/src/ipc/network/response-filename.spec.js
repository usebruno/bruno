const { getResponseFileNameFromContentType } = require('./response-filename');

describe('getResponseFileNameFromContentType', () => {
  it.each([
    'application/problem+json',
    'application/vnd.api+json; charset=utf-8',
    'Application/Vnd.Example+JSON ; charset=UTF-8'
  ])('suggests a JSON filename for %s', (contentType) => {
    expect(getResponseFileNameFromContentType(contentType)).toBe('response.json');
  });

  it.each([
    ['application/json; charset=utf-8', 'response.json'],
    ['application/ld+json', 'response.jsonld'],
    ['image/png', 'response.png'],
    ['application/x-unknown; name=foo+json', 'response.txt'],
    [undefined, 'response.txt']
  ])('keeps the existing filename for %s', (contentType, expected) => {
    expect(getResponseFileNameFromContentType(contentType)).toBe(expected);
  });
});
