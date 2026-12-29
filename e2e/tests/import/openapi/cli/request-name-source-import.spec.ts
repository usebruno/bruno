import { test, expect } from '../../../../playwright';
import path from 'path';
import { importOpenApiWithCli } from '../../../../utils';

const specPath = path.resolve(__dirname, '../fixtures/openapi-request-naming.yaml');
const allFieldsSpec = path.resolve(__dirname, '../fixtures/all-fields.openapi.yml');

const importedNames = async (createTmpDir: (tag?: string) => Promise<string>, flags: string[]) =>
  importOpenApiWithCli(specPath, path.join(await createTmpDir('openapi-request-name-source-cli'), 'collection.json'), flags).items.map((item) => item.name);

const allFieldsNames = async (createTmpDir: (tag?: string) => Promise<string>, flags: string[]) =>
  importOpenApiWithCli(allFieldsSpec, path.join(await createTmpDir('openapi-naming-cli'), 'collection.json'), flags).items.map((item: { name: string }) => item.name);

test.describe('CLI: OpenAPI import with --request-name-source', () => {
  test('names requests from the summary by default', async ({ createTmpDir }) => {
    expect(await importedNames(createTmpDir, [])).toEqual(['Find pet by ID', 'listPets', 'Adds a pet to the store', '/health']);
  });

  test('names requests from the chosen field, falling back where it is missing', async ({ createTmpDir }) => {
    expect(await importedNames(createTmpDir, ['--request-name-source', 'operationId'])).toEqual(['getPetById', 'listPets', 'Adds a pet to the store', '/health']);
    expect(await importedNames(createTmpDir, ['--request-name-source', 'description'])).toEqual(['Returns a single pet', 'Lists every pet in the store', 'Adds a pet to the store', '/health']);
    expect(await importedNames(createTmpDir, ['--request-name-source', 'path'])).toEqual(['/pets/{petId}', '/pets', '/pets', '/health']);
  });

  test('rejects an unknown source', async ({ createTmpDir }) => {
    await expect(importedNames(createTmpDir, ['--request-name-source', 'title'])).rejects.toThrow(/Invalid values/);
  });

  test(
    'TC-8612: Verify the CLI request names match the app',
    { tag: '@sanity' },
    async ({ createTmpDir }) => {
      await test.step('Verify CLI summary names match the app Summary import', async () => {
        expect(await allFieldsNames(createTmpDir, ['--request-name-source', 'summary'])).toEqual([
          'List users',
          'Create user',
          'Get user'
        ]);
      });

      await test.step('Verify CLI operationId names match the app operationId import', async () => {
        expect(await allFieldsNames(createTmpDir, ['--request-name-source', 'operationId'])).toEqual([
          'listUsers',
          'createUser',
          'getUser'
        ]);
      });

      await test.step('Verify CLI description names match the app Description import', async () => {
        expect(await allFieldsNames(createTmpDir, ['--request-name-source', 'description'])).toEqual([
          'Returns every user',
          'Creates a user',
          'Returns one user'
        ]);
      });

      await test.step('Verify CLI path names match the app Path import', async () => {
        expect(await allFieldsNames(createTmpDir, ['--request-name-source', 'path'])).toEqual([
          '/users',
          '/users',
          '/users/{id}'
        ]);
      });

      await test.step('Verify omitting the flag defaults to Summary', async () => {
        expect(await allFieldsNames(createTmpDir, [])).toEqual(['List users', 'Create user', 'Get user']);
      });
    }
  );
});
