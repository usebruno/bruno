import { buildSchema } from 'graphql';
import { generateQueryString, parseQueryToState } from './queryBuilder';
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

  it('removes the only active variable without leaving a dangling comma', () => {
    const text = '{"id":42,\n// "unused":true\n}';
    const updated = mergeVariables(text, new Set(['id']), {});
    expect(updated).toContain('// "unused":true');
    expect(parseVariables(updated)).toEqual({});
  });

  it.each([
    ['query Q($filter: Filter) { search(filter: $filter) }', '{"filter":{"ids":[1,null,]},}'],
    ['query Q($ids: [Int]) { search(filter: {ids: $ids}) }', '{"ids":[1,null,]}']
  ])('round-trips nested nullable lists in %s', (query, variables) => {
    const schema = buildSchema('input Filter { ids: [Int] } type Query { search(filter: Filter): String }');
    const { selections, argValues, enabledArgs } = parseQueryToState(query, schema, variables);
    const result = generateQueryString(selections, argValues, schema, 'Query', enabledArgs);
    expect(Object.values(result.variables)).toEqual([[1, null]]);
  });

  it('rejects repeated commas', () => {
    expect(() => parseVariables('{"ids":[1,,]}')).toThrow();
  });
});
