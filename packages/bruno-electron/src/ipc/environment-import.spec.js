const { cleanupParserWorkers } = require('@usebruno/filestore');
const { parseBruEnvironment } = require('./environment-import');

describe('parseBruEnvironment', () => {
  afterAll(() => cleanupParserWorkers());

  it('preserves disabled variables, secret placeholders and inheritance', async () => {
    const environment = await parseBruEnvironment(null, `extends: Base
vars {
  ~port: 8000
}
vars:secret [
  token
]`);

    expect(environment.extends).toBe('Base');
    expect(environment.variables).toMatchObject([
      { name: 'port', value: '8000', enabled: false },
      { name: 'token', value: '', secret: true }
    ]);
  });

  it('supplies an empty variable list for an environment that only inherits', async () => {
    await expect(parseBruEnvironment(null, 'extends: Base')).resolves.toEqual({ extends: 'Base', variables: [] });
  });

  it('keeps stacked descriptions on the typed variable they describe', async () => {
    const environment = await parseBruEnvironment(null, `vars {
  @description("First")
  @description("Second")
  @number
  port: 8000
}`);

    expect(environment.variables).toMatchObject([
      { name: 'port', description: 'First\nSecond', dataType: 'number', value: 8000 }
    ]);
  });

  it('keeps all descriptions on a secret placeholder', async () => {
    const environment = await parseBruEnvironment(null, `vars:secret [
  @description("First")
  @description("Second")
  token
]`);
    expect(environment.variables).toMatchObject([
      { name: 'token', value: '', secret: true, description: 'First\nSecond' }
    ]);
  });

  it('rejects an annotated nameless source row', async () => {
    await expect(parseBruEnvironment(null, `vars {
  @custom
  @description("note")
  : value
}`)).rejects.toThrow('named environment variable');
  });

  it('rejects blank, non-text and oversized input before parsing', async () => {
    await expect(parseBruEnvironment(null, '  ')).rejects.toThrow('non-empty');
    await expect(parseBruEnvironment(null, {})).rejects.toThrow('non-empty');
    await expect(parseBruEnvironment(null, 'x'.repeat(5 * 1024 * 1024 + 1))).rejects.toThrow('5 MB');
  });

  it('rejects a request file without exposing parser diagnostics', async () => {
    const request = 'meta {\n  name: Private\n  type: http\n}';
    await expect(parseBruEnvironment(null, request)).rejects.toThrow(/^Unable to parse Bruno environment$/);
  });
});
