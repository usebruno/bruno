const { bruToJsonV2, collectionBruToJson, bruToEnvJsonV2 } = require('../../src');

describe('UTF-8 byte order mark in .bru files', () => {
  it.each([
    ['request', bruToJsonV2, 'meta {\r\n  name: Sample\r\n  type: http\r\n  seq: 1\r\n}\r\n'],
    ['collection', collectionBruToJson, 'headers {\n  Accept: application/json\n}\n'],
    ['environment', bruToEnvJsonV2, 'vars {\n  host: example.com\n}\n']
  ])('parses %s files identically with and without a leading BOM', (_, parse, input) => {
    expect(parse('\uFEFF' + input)).toEqual(parse(input));
  });

  it('accepts a UTF-8 buffer with a leading BOM', () => {
    const input = Buffer.from('\uFEFFmeta {\n  name: Café\n  type: http\n  seq: 1\n}\n');

    expect(bruToJsonV2(input).meta.name).toBe('Café');
  });

  it('preserves a U+FEFF inside a value', () => {
    const result = bruToEnvJsonV2('\uFEFFvars {\n  label: left\uFEFFright\n}\n');

    expect(result.variables[0].value).toBe('left\uFEFFright');
  });
});
