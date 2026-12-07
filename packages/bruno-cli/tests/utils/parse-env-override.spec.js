const { describe, it, expect } = require('@jest/globals');
const { parseEnvOverride } = require('../../src/utils/parse-env-override');

describe('parseEnvOverride', () => {
  it.each([
    ['a=one\ntwo', ['a', 'one\ntwo']],
    ['a=one\r\ntwo', ['a', 'one\r\ntwo']],
    ['a=one\n', ['a', 'one\n']],
    ['a=one=two', ['a', 'one=two']],
    ['a=', ['a', '']],
    ['a', null],
    ['=one', null],
    ['a=one', ['a', 'one']]
  ])('parses %j without losing value characters', (input, expected) => {
    expect(parseEnvOverride(input)).toEqual(expected);
  });
});
