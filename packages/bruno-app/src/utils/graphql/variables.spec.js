import { mergeVariables, parseVariables } from './variables';

describe('query builder variables', () => {
  it('keeps a disabled final variable while editing an active one', () => {
    const text = '{"id":42,\n// "unused":true\n}';
    const updated = mergeVariables(text, new Set(['id']), { id: 43 });
    expect(updated).toContain('// "unused":true');
    expect(parseVariables(updated)).toEqual({ id: 43 });
  });

  it('preserves literal nulls, string values and unrelated variables', () => {
    const text = '{"ids":[1,null,], "label":"// literal",}';
    expect(parseVariables(mergeVariables(text, new Set(), { id: 2 }))).toEqual({
      ids: [1, null], label: '// literal', id: 2
    });
  });

  it('rejects repeated commas', () => {
    expect(() => parseVariables('{"ids":[1,,]}')).toThrow();
  });
});
