import { test, expect } from '../../../playwright';
import path from 'path';
import {
  importCollection,
  addEnvironmentVariables,
  saveEnvironment,
  sendRequest,
  expectResponseContains,
  removeCollection,
  selectEnvironment,
  buildCommonLocators
} from '../../../pages';

test.describe('Collection Environment Create Tests', () => {
  test('TC-269: should import collection and create environment for request usage', { tag: '@sanity' }, async ({
    page,
    createTmpDir,
    recordToasts
  }) => {
    const collectionFile = path.join(__dirname, 'fixtures', 'bruno-collection.json');
    const locators = buildCommonLocators(page);

    await test.step('Import collection', async () => {
      await importCollection(page, collectionFile, await createTmpDir('env-test'), {
        expectedCollectionName: 'test_collection'
      });
    });

    const toasts = await recordToasts(page);

    await test.step('Open the No Environment dropdown', async () => {
      await locators.environment.selector().click();
    });

    await test.step('Verify that the collection tab is selected with create and import buttons', async () => {
      await expect(locators.environment.collectionTab()).toHaveClass(/(^|\s)active(\s|$)/);
      await expect(locators.environment.createEnvButton()).toBeVisible();
      await expect(locators.environment.importEmptyStateButton()).toBeVisible();
    });

    await test.step('Create the environment from the modal', async () => {
      await locators.environment.createEnvButton().click();
      await locators.environment.createModalNameInput().fill('Test Environment');
      await locators.environment.createModalCreateButton().click();
    });

    await test.step('Verify that the success toast is shown and the new environment is open', async () => {
      await expect.poll(toasts.messages).toContain('Environment created in collection');
      await expect(locators.environment.collectionEnvTab()).toBeVisible();
      await expect(locators.environment.detailsTitle()).toHaveText('Test Environment');
    });

    await selectEnvironment(page, 'Test Environment');

    await test.step('Add variables to the environment', async () => {
      await addEnvironmentVariables(page, [
        { name: 'host', value: 'https://echo.usebruno.com' },
        { name: 'userId', value: '1' },
        { name: 'postTitle', value: 'Test Post from Environment' },
        { name: 'postBody', value: 'This is a test post body with environment variables' },
        { name: 'secretApiToken', value: 'super-secret-token-12345', isSecret: true }
      ]);

      await saveEnvironment(page);
    });

    await test.step('Verify that the new environment is selected', async () => {
      await expect(locators.environment.currentEnvironment()).toContainText('Test Environment');
    });

    await test.step('Test GET request with environment variables', async () => {
      await page.locator('.collection-item-name').first().click();
      await expect(locators.request.urlLine()).toContainText('{{host}}');
      await sendRequest(page, 200);
    });

    await test.step('Verify response contains environment variables', async () => {
      await expectResponseContains(page, [
        '"userId": 1',
        '"title": "Test Post from Environment"',
        '"body": "This is a test post body with environment variables"',
        '"apiToken": "super-secret-token-12345"'
      ]);
    });

    await test.step('Cleanup', async () => {
      await removeCollection(page, 'test_collection');
    });
  });
});
