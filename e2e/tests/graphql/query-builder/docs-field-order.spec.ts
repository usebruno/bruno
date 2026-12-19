import * as path from 'path';
import { test, expect } from '../../../playwright';
import {
  buildCommonLocators,
  closeAllCollections,
  loadGraphqlSchemaFromFile,
  openGraphqlQueryBuilder,
  openRequest
} from '../../../pages';

test.afterEach(async ({ pageWithUserData: page }) => {
  await closeAllCollections(page);
});

test('GraphQL Docs can sort fields across types and restore schema order', async ({
  pageWithUserData: page,
  reuseOrLaunchElectronApp
}, testInfo) => {
  const electronApp = await reuseOrLaunchElectronApp({ testFile: testInfo.file });
  const schemaPath = path.join(__dirname, 'fixtures', 'deep-schema.graphql');
  const { graphqlQueryBuilder: gql } = buildCommonLocators(page);
  const fields = gql.docsFields();
  const sortFields = gql.docsSortFields();
  const schemaOrder = ['deepTree', 'deepSearch', 'tree'];

  await test.step('Open the Query docs in schema order', async () => {
    await openRequest(page, 'graphql-query-builder', 'deep-nesting-echo');
    await openGraphqlQueryBuilder(page);
    await loadGraphqlSchemaFromFile(page, electronApp, schemaPath, 'Query.deepTree');
    await gql.actionsButton().click();
    await gql.docsItem().click();
    await gql.docsType('Query').click();
    await expect(fields).toHaveText(schemaOrder);
  });

  await test.step('Sort the fields and follow a type link', async () => {
    await sortFields.check();
    await expect(fields).toHaveText(['deepSearch', 'deepTree', 'tree']);
    await gql.docsType('TreeNode').click();
    await expect(sortFields).toBeChecked();
    await expect(fields).toHaveText(['child', 'children', 'depth', 'id', 'label', 'parent']);
  });

  await test.step('Go back and turn sorting off', async () => {
    await gql.docsBack('Query').click();
    await expect(sortFields).toBeChecked();
    await sortFields.uncheck();
    await expect(fields).toHaveText(schemaOrder);
  });
});
