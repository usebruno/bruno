import translateBruToPostman from '../../../src/utils/bruno-to-postman-translator';
import { postmanVariableGetter, postmanVariableHas } from '../../../src/utils/postman-to-bruno-translator';
import postmanTranslation from '../../../src/postman/postman-translations';

describe('postmanTranslations - variables commands', () => {
  test('should translate environment variable commands', () => {
    const inputScript = `
      pm.environment.get('key');
      pm.environment.set('key', 'value');
    `;
    const result = postmanTranslation(inputScript);
    expect(result).toContain('bru.getEnvVar(\'key\')');
    expect(result).toContain('bru.setEnvVar(\'key\', \'value\')');
  });

  test('should translate runtime variable commands', () => {
    const inputScript = `
      pm.variables.get('key');
      pm.variables.set('key', 'value');
    `;
    const result = postmanTranslation(inputScript);
    expect(result).toContain(`${postmanVariableGetter}('key')`);
    expect(result).toContain('bru.setVar(\'key\', \'value\')');
  });

  test('should translate pm.collectionVariables.get', () => {
    const inputScript = 'pm.collectionVariables.get(\'key\');';
    const result = postmanTranslation(inputScript);
    expect(result).toContain('bru.getCollectionVar(\'key\')');
  });

  test('should translate pm.expect with pm.environment.has', () => {
    const inputScript = 'pm.expect(pm.environment.has(\'key\')).to.be.true;';
    const result = postmanTranslation(inputScript);
    expect(result).toContain('bru.getEnvVar(\'key\') !== undefined && bru.getEnvVar(\'key\') !== null');
    expect(result).toContain('.to.be.true');
  });

  test('should translate pm.collectionVariables.set to bru.setCollectionVar', () => {
    const inputScript = 'pm.collectionVariables.set(\'key\', \'value\');';
    expect(postmanTranslation(inputScript)).toBe('bru.setCollectionVar(\'key\', \'value\');');
  });

  test('should translate pm.collectionVariables.unset to bru.deleteCollectionVar', () => {
    const inputScript = 'pm.collectionVariables.unset(\'key\');';
    expect(postmanTranslation(inputScript)).toBe('bru.deleteCollectionVar(\'key\');');
  });

  test('should translate pm.collectionVariables.clear to bru.deleteAllCollectionVars', () => {
    const inputScript = 'pm.collectionVariables.clear();';
    expect(postmanTranslation(inputScript)).toBe('bru.deleteAllCollectionVars();');
  });

  test('should translate pm.collectionVariables.toObject to bru.getAllCollectionVars', () => {
    const inputScript = 'const vars = pm.collectionVariables.toObject();';
    expect(postmanTranslation(inputScript)).toBe('const vars = bru.getAllCollectionVars();');
  });

  test('should translate pm.globals.unset to bru.deleteGlobalEnvVar', () => {
    const inputScript = 'pm.globals.unset(\'token\');';
    expect(postmanTranslation(inputScript)).toBe('bru.deleteGlobalEnvVar(\'token\');');
  });

  test('should translate pm.globals.clear to bru.deleteAllGlobalEnvVars', () => {
    const inputScript = 'pm.globals.clear();';
    expect(postmanTranslation(inputScript)).toBe('bru.deleteAllGlobalEnvVars();');
  });
});

describe('pm.variables.get and has scope precedence', () => {
  test('uses the same lookup when parsing fails', () => {
    const onTranslationFailure = jest.fn();
    const script = postmanTranslation('pm.variables.has("id"); pm.variables.get("id"); if (', { onTranslationFailure, logFailures: false });
    expect(onTranslationFailure).toHaveBeenCalledWith(expect.objectContaining({ fallback: 'regex' }));
    expect(script).toBe(`${postmanVariableHas}("id"); ${postmanVariableGetter}("id"); if (`);
  });

  test.each([
    [{}, false, undefined],
    [{ collection: 'collection' }, true, 'collection'],
    [{ local: 'local', collection: 'collection' }, true, 'local']
  ])('ignores environment name metadata while preserving real __name__ values in %j', (values, present, value) => {
    const bru = {
      hasVar: () => 'local' in values,
      getVar: () => values.local,
      hasEnvVar: (key) => key === '__name__',
      getEnvVar: () => 'selected environment',
      hasCollectionVar: () => 'collection' in values,
      getCollectionVar: () => values.collection,
      hasGlobalEnvVar: () => false,
      getGlobalEnvVar: () => undefined
    };
    const script = postmanTranslation('[pm.variables.has("__name__"), pm.variables.get("__name__")]');
    expect(new Function('bru', 'return ' + script)(bru)).toEqual([present, value]);
  });

  test.each([
    [{ local: false, env: 'env' }, false],
    [{ env: 0, collection: 'collection' }, 0],
    [{ collection: '', global: 'global' }, ''],
    [{ global: 'global' }, 'global'],
    [{}, undefined]
  ])('reads the closest defined scope for %j', (values, expected) => {
    const bru = {
      hasVar: () => 'local' in values,
      getVar: () => values.local,
      hasEnvVar: () => 'env' in values,
      getEnvVar: () => values.env,
      hasCollectionVar: () => 'collection' in values,
      getCollectionVar: () => values.collection,
      hasGlobalEnvVar: (name) => name === 'name' && 'global' in values,
      getGlobalEnvVar: (name) => name === 'name' ? values.global : undefined
    };
    const key = jest.fn(() => 'name');
    const script = postmanTranslation('pm.variables.get(key());');
    const read = new Function('bru', 'key', 'return ' + script);
    expect(read(bru, key)).toBe(expected);
    expect(key).toHaveBeenCalledTimes(1);

    key.mockClear();
    const check = new Function('bru', 'key', 'return ' + postmanTranslation('pm.variables.has(key());'));
    expect(check(bru, key)).toBe(expected !== undefined);
    expect(key).toHaveBeenCalledTimes(1);
  });
});

describe('scope lookup translation boundaries', () => {
  test.each([
    'const value = pm.variables.get("id");',
    'consume(pm.variables.get);',
    'const read = pm.variables.get;',
    'const obj = { read: pm.variables.get };',
    'consume(pm.variables.get, pm.variables.has);',
    'consume(pm.variables.has);',
    'pm.variables.has(pm.variables.get("id"));'
  ])('keeps repeated import and export stable for %s', (original) => {
    const imported = postmanTranslation(original);
    const exported = translateBruToPostman(imported);
    expect(exported).toBe(original);
    expect(postmanTranslation(exported)).toBe(imported);
  });

  test('restores a reformatted lookup without an exact bru.hasVar substring', () => {
    const original = 'pm.variables.get("id");';
    const formatted = postmanTranslation(original).replace('bru.hasVar', 'bru . hasVar');
    expect(translateBruToPostman(formatted)).toBe(original);
  });

  test.each(['get', 'has'])('preserves the statement boundary before %s', (method) => {
    const script = postmanTranslation(`const a = 1\npm.variables.${method}("id")`);
    expect(script).toContain('1\n;(');
  });
});
