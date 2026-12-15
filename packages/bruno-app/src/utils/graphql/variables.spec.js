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

  it.each([
    ['[String]', '{"ids":["","a",]}', ['', 'a']],
    ['[[Int]]', '{"ids":[[1,2],[3],null,]}', [[1, 2], [3], null]],
    ['[Int]', '{"ids":[]}', []]
  ])('keeps parsed %s lists intact when toggling an unrelated field', (type, text, expected) => {
    const schema = buildSchema(`type Query { search(ids: ${type}): String other: String }`);
    const query = `query Q($ids: ${type}) { search(ids: $ids) }`;
    const { selections, argValues, enabledArgs } = parseQueryToState(query, schema, text);
    selections.add('Query.other');
    const result = generateQueryString(selections, argValues, schema, 'Query', enabledArgs);
    expect(result.variables.ids).toEqual(expected);
  });

  it.each([
    ['[String]', '{"ids":["","a",]}', 'b', ['', 'b']],
    ['[[Int]]', '{"ids":[[1,2],[3],null,]}', '[4]', [[1, 2], [4], null]]
  ])('retains sibling rows when editing a %s list', (type, text, replacement, expected) => {
    const schema = buildSchema(`type Query { search(ids: ${type}): String }`);
    const query = `query Q($ids: ${type}) { search(ids: $ids) }`;
    const { selections, argValues, enabledArgs } = parseQueryToState(query, schema, text);
    const key = 'Query.search.ids';
    const rows = [...argValues.get(key)];
    rows[1] = replacement;
    argValues.set(key, rows);
    const result = generateQueryString(selections, argValues, schema, 'Query', enabledArgs);
    expect(result.variables.ids).toEqual(expected);
  });

  it('rejects repeated commas', () => {
    expect(() => parseVariables('{"ids":[1,,]}')).toThrow();
  });
});
