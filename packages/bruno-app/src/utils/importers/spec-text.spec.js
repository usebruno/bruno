import { isJsonFile, parseSpecText } from './spec-text';

describe('isJsonFile', () => {
  it.each([
    ['a .json file', { name: 'api.json', type: '' }, true],
    ['an upper-case .JSON file', { name: 'API.JSON', type: '' }, true],
    ['a JSON mime type', { name: 'api', type: 'application/json' }, true],
    ['a YAML file', { name: 'api.yaml', type: '' }, false]
  ])('recognises %s', (_, file, expected) => {
    expect(isJsonFile(file)).toBe(expected);
  });
});

describe('parseSpecText', () => {
  it('keeps YAML dates as strings', () => {
    expect(parseSpecText('example: 2024-01-01', false)).toEqual({ example: '2024-01-01' });
  });

  it('parses JSON-looking text as JSON when the type is unknown', () => {
    expect(parseSpecText('{"a": 1}')).toEqual({ a: 1 });
  });

  it('falls back to YAML when JSON-looking text is not JSON', () => {
    expect(parseSpecText('[a, b]')).toEqual(['a', 'b']);
  });

  it('rejects invalid JSON when told the text is JSON', () => {
    expect(() => parseSpecText('a: 1', true)).toThrow();
  });
});
