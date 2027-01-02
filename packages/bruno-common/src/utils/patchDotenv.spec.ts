import { parseDotenv, patchDotenv } from './patchDotenv';
import * as dotenv from 'dotenv';

const parse = (content: string): Record<string, string> => dotenv.parse(Buffer.from(content));

const toVariables = (values: Record<string, string>) =>
  Object.entries(values).map(([name, value]) => ({ name, value }));

const sample = [
  '# ==========================================',
  '# Top-of-file comment',
  '# ==========================================',
  '',
  '# --- Section: basic ---',
  'PLAIN=hello',
  'EMPTY=',
  'EMPTY_DQ=""',
  '',
  '# --- Section: whitespace ---',
  'SPACES_AROUND_EQ = spaced',
  'LEADING_SPACE="   leading"',
  '',
  '# --- Section: quote styles ---',
  'DOUBLE_QUOTED="double"',
  'SINGLE_QUOTED=\'single\'',
  'BACKTICK_QUOTED=`backtick`',
  'UNMATCHED_QUOTE="starts but never ends',
  '',
  '# --- Section: comments ---',
  'INLINE_COMMENT=value # this is an inline comment',
  'HASH_IN_DQ="pass#word"',
  'DQ_ESCAPED_QUOTE="say \\"hi\\""',
  '#COMMENTED_OUT_VAR=should_not_load',
  '   # indented comment',
  '',
  '# --- Section: escapes & newlines ---',
  'DQ_NEWLINE="line1\\nline2"',
  'UNQUOTED_BACKSLASH=C:\\Users\\bruno\\path',
  'MULTILINE="first line',
  'second line',
  'third line"',
  '',
  '# --- Section: key oddities ---',
  'export EXPORTED_VAR=exported',
  'DUPLICATE=first',
  'DUPLICATE=second',
  '',
  '',
  '# two blank lines above',
  'LAST_NO_NEWLINE=end'
].join('\n');

const sampleVariables = () => toVariables(parse(sample));

const withValue = (name: string, value: string) =>
  sampleVariables().map((v) => (v.name === name ? { name, value } : v));

const withoutVariable = (name: string) => sampleVariables().filter((v) => v.name !== name);

const changedLines = (before: string, after: string) => {
  const beforeLines = before.split('\n');
  const afterLines = after.split('\n');
  return afterLines.filter((line, index) => line !== beforeLines[index]);
};

describe('patchDotenv', () => {
  test('it should return the content unchanged when no value changed', () => {
    expect(patchDotenv(sample, sampleVariables())).toBe(sample);
  });

  test('it should change only the line of the edited variable', () => {
    const output = patchDotenv(sample, withValue('PLAIN', 'changed'));
    expect(changedLines(sample, output)).toEqual(['PLAIN=changed']);
  });

  test('it should keep the original quote style', () => {
    let output = patchDotenv(sample, withValue('DOUBLE_QUOTED', 'new'));
    expect(changedLines(sample, output)).toEqual(['DOUBLE_QUOTED="new"']);

    output = patchDotenv(sample, withValue('SINGLE_QUOTED', 'new'));
    expect(changedLines(sample, output)).toEqual(['SINGLE_QUOTED=\'new\'']);

    output = patchDotenv(sample, withValue('BACKTICK_QUOTED', 'new'));
    expect(changedLines(sample, output)).toEqual(['BACKTICK_QUOTED=`new`']);

    output = patchDotenv(sample, withValue('EMPTY_DQ', 'filled'));
    expect(changedLines(sample, output)).toEqual(['EMPTY_DQ="filled"']);

    output = patchDotenv(sample, withValue('DQ_ESCAPED_QUOTE', 'say \\"bye\\"'));
    expect(changedLines(sample, output)).toEqual(['DQ_ESCAPED_QUOTE="say \\"bye\\""']);
    expect(parse(output).DQ_ESCAPED_QUOTE).toBe('say \\"bye\\"');
  });

  test('it should keep export, spacing around = and inline comments', () => {
    let output = patchDotenv(sample, withValue('EXPORTED_VAR', 'new'));
    expect(changedLines(sample, output)).toEqual(['export EXPORTED_VAR=new']);

    output = patchDotenv(sample, withValue('SPACES_AROUND_EQ', 'new'));
    expect(changedLines(sample, output)).toEqual(['SPACES_AROUND_EQ = new']);

    output = patchDotenv(sample, withValue('INLINE_COMMENT', 'new'));
    expect(changedLines(sample, output)).toEqual(['INLINE_COMMENT=new # this is an inline comment']);
  });

  test('it should requote a value that no longer fits the original style', () => {
    let output = patchDotenv(sample, withValue('PLAIN', 'has#hash'));
    expect(changedLines(sample, output)).toEqual(['PLAIN=\'has#hash\'']);

    output = patchDotenv(sample, withValue('SINGLE_QUOTED', 'it\'s'));
    expect(changedLines(sample, output)).toEqual(['SINGLE_QUOTED=it\'s']);
    expect(parse(output).SINGLE_QUOTED).toBe('it\'s');
  });

  test('it should keep newline style for double-quoted values', () => {
    let output = patchDotenv(sample, withValue('MULTILINE', 'one\ntwo'));
    expect(output).toContain('MULTILINE="one\ntwo"\n\n# --- Section: key oddities ---');

    output = patchDotenv(sample, withValue('DQ_NEWLINE', 'a\nb'));
    expect(changedLines(sample, output)).toEqual(['DQ_NEWLINE="a\\nb"']);
  });

  test('it should remove the line of a deleted variable', () => {
    const output = patchDotenv(sample, withoutVariable('INLINE_COMMENT'));
    expect(output).toBe(sample.replace('INLINE_COMMENT=value # this is an inline comment\n', ''));
  });

  test('it should remove all lines of a deleted multiline variable', () => {
    const output = patchDotenv(sample, withoutVariable('MULTILINE'));
    expect(output).toBe(sample.replace('MULTILINE="first line\nsecond line\nthird line"\n', ''));
  });

  test('it should remove the last line without leaving a trailing newline', () => {
    const output = patchDotenv(sample, withoutVariable('LAST_NO_NEWLINE'));
    expect(output).toBe(sample.replace('\nLAST_NO_NEWLINE=end', ''));
  });

  test('it should update only the last occurrence of a duplicate key', () => {
    const output = patchDotenv(sample, withValue('DUPLICATE', 'third'));
    expect(changedLines(sample, output)).toEqual(['DUPLICATE=third']);
    expect(output).toContain('DUPLICATE=first\nDUPLICATE=third');
  });

  test('it should remove every occurrence of a deleted duplicate key', () => {
    const output = patchDotenv(sample, withoutVariable('DUPLICATE'));
    expect(output).not.toContain('DUPLICATE');
    expect(output).toContain('export EXPORTED_VAR=exported\n\n\n# two blank lines above');
  });

  test('it should append new variables at the end', () => {
    const output = patchDotenv(sample, [...sampleVariables(), { name: 'NEW_KEY', value: 'a#b' }]);
    expect(output).toBe(`${sample}\nNEW_KEY='a#b'`);
  });

  test('it should keep a trailing newline when appending', () => {
    const content = 'A=1\n';
    expect(patchDotenv(content, [{ name: 'A', value: '1' }, { name: 'B', value: '2' }])).toBe('A=1\nB=2\n');
  });

  test('it should write all variables when the content is empty', () => {
    expect(patchDotenv('', [{ name: 'A', value: '1' }, { name: 'B', value: '2' }])).toBe('A=1\nB=2');
  });

  test('it should remove the next line before filling an empty value right above it', () => {
    expect(patchDotenv('A=\nB=2', [{ name: 'A', value: 'x' }])).toBe('A=x');
  });

  test('it should rewrite the file when patching would change what dotenv loads', () => {
    const output = patchDotenv('X=1\nKEY:', [{ name: 'X', value: '1' }, { name: 'NEW', value: 'v' }]);
    expect(output).toBe('X=1\nNEW=v');
    expect(parse(output)).toEqual({ X: '1', NEW: 'v' });
  });

  test('it should rewrite the file when patching would load a wrong value for the same name', () => {
    const output = patchDotenv('A=1\nKEY:', [{ name: 'A', value: '1' }, { name: 'KEY', value: 'v' }]);
    expect(output).toBe('A=1\nKEY=v');
    expect(parse(output)).toEqual({ A: '1', KEY: 'v' });
  });

  test('it should keep comments when a value is wrapped in quotes', () => {
    expect(patchDotenv('# note\nA=abc\n', [{ name: 'A', value: '"x"' }])).toBe('# note\nA="x"\n');
    expect(patchDotenv('# note\nA=\'abc\'\n', [{ name: 'A', value: '"x"' }])).toBe('# note\nA=\'"x"\'\n');
  });

  test('it should keep CRLF line endings', () => {
    const content = '# comment\r\nA=1\r\nB=2\r\n';
    const output = patchDotenv(content, [{ name: 'A', value: 'x' }, { name: 'C', value: '3' }]);
    expect(output).toBe('# comment\r\nA=x\r\nC=3\r\n');
  });

  test('it should load the same values dotenv would load from a full rewrite', () => {
    const variables = sampleVariables().map((v) => ({ ...v, value: `${v.value}-x` }));
    const expected = Object.fromEntries(variables.map((v) => [v.name, v.value]));
    expect(parse(patchDotenv(sample, variables))).toEqual(expected);
  });
});

describe('parseDotenv', () => {
  test('it should load the same values as dotenv', () => {
    expect(parseDotenv(sample)).toEqual(parse(sample));
  });

  test('it should leave inline comments out of the value', () => {
    expect(parseDotenv('A=abc # comment')).toEqual({ A: 'abc' });
  });

  test('it should read multiline values, export and spaces around =', () => {
    const content = 'MULTILINE="first\nsecond"\nexport EXPORTED=1\nSPACED = value';
    expect(parseDotenv(content)).toEqual({ MULTILINE: 'first\nsecond', EXPORTED: '1', SPACED: 'value' });
  });

  test('it should read CRLF content', () => {
    expect(parseDotenv('A=1\r\nB="x\r\ny"\r\n')).toEqual(parse('A=1\r\nB="x\r\ny"\r\n'));
  });
});
