import path from 'path';
import { test, expect, Page } from '../../../playwright';
import {
  addEnvironmentVariable,
  addRowToActiveTab,
  buildCommonLocators,
  closeAllCollections,
  closeEnvironmentPanel,
  deleteEnvironmentVariable,
  dismissModalIfOpen,
  fillEnvironmentVariableDescription,
  fillRequestUrl,
  openCollectionFromDialog,
  openEnvironmentConfigTab,
  openRequest,
  readEditorValue,
  revealSecretRowValue,
  saveActiveEnvironmentTab,
  selectEnvironment,
  sendRequest,
  setEnvironmentVariableValue
} from '../../../pages';

const reopenEnvironment = async (page: Page) => {
  const { environment, sidebar } = buildCommonLocators(page);
  await closeEnvironmentPanel(page);
  await environment.collectionEnvTab().waitFor({ state: 'detached' });
  await sidebar.collectionExact('env collection').click();
  await openEnvironmentConfigTab(page);
};

test.describe('Collection environment variables', () => {
  test.beforeEach(async ({ page, electronApp, collectionFixturePath }) => {
    const { sidebar } = buildCommonLocators(page);
    await openCollectionFromDialog(page, electronApp, path.join(collectionFixturePath, 'env-collection'));
    await sidebar.collectionExact('env collection').click();
    await selectEnvironment(page, 'local');
    await openEnvironmentConfigTab(page);
  });

  test.afterEach(async ({ page }) => {
    await dismissModalIfOpen(page);
    await closeAllCollections(page);
  });

  test('TC-270: Create vars under collection environment', { tag: '@sanity' }, async ({ page, recordToasts }) => {
    const { environment } = buildCommonLocators(page);
    const toasts = await recordToasts(page);

    await test.step('Verify that the Variables tab is selected by default', async () => {
      await expect(environment.variablesTab()).toHaveAttribute('aria-selected', 'true');
    });

    await addRowToActiveTab(page, 'host', 'https://example.com');
    await fillEnvironmentVariableDescription(page, 'host', 'host description');

    await test.step('Click on the save button', async () => {
      await environment.saveButton().click();
    });

    await test.step('Verify that the success toast is shown', async () => {
      await expect.poll(toasts.messages).toContain('Changes saved successfully');
    });

    await reopenEnvironment(page);

    await test.step('Verify that the saved variable keeps its value and description', async () => {
      await expect(environment.varRowValueLine('host')).toHaveText('https://example.com');
      await expect.poll(() => readEditorValue(environment.varRowDescriptionEditor('host'))).toBe('host description');
    });
  });

  test('TC-3231: Verify adding, editing and deleting a secret variable', { tag: '@sanity' }, async ({ page }) => {
    const { environment } = buildCommonLocators(page);
    const initialValue = 'initial-token';
    const updatedValue = 'updated-secret-token';

    await test.step('Add a secret, save and reopen the environment', async () => {
      await environment.secretsTab().click();
      await addRowToActiveTab(page, 'apiToken', initialValue);
      await saveActiveEnvironmentTab(page);
      await reopenEnvironment(page);
      await environment.secretsTab().click();
    });

    await test.step('Verify that the saved secret is in the list with a masked value', async () => {
      await expect(environment.varRowValueLine('apiToken')).toHaveText('*'.repeat(initialValue.length));
    });

    await test.step('Edit the secret value, save and reopen the environment', async () => {
      await setEnvironmentVariableValue(page, 'apiToken', updatedValue);
      await saveActiveEnvironmentTab(page);
      await reopenEnvironment(page);
    });

    await revealSecretRowValue(page, 'apiToken');

    await test.step('Verify that the revealed secret shows the new saved value', async () => {
      await expect(environment.varRowValueLine('apiToken')).toHaveText(updatedValue);
    });

    await test.step('Delete the secret, save and reopen the environment', async () => {
      await deleteEnvironmentVariable(page, 'apiToken');
      await saveActiveEnvironmentTab(page);
      await reopenEnvironment(page);
      await environment.secretsTab().click();
    });

    await test.step('Verify that the secret is gone from the saved list', async () => {
      await expect(environment.secretsTab()).toHaveAttribute('aria-selected', 'true');
      await expect(environment.addRowNameInput()).toHaveValue('');
      await expect(environment.varRow('apiToken')).toHaveCount(0);
    });
  });

  test('TC-3232: Verify adding, editing and deleting a variable under the Variables tab', { tag: '@sanity' }, async ({ page }) => {
    const { environment } = buildCommonLocators(page);

    await test.step('Add a variable, save and reopen the environment', async () => {
      await addRowToActiveTab(page, 'host', 'https://initial.example.com');
      await saveActiveEnvironmentTab(page);
      await reopenEnvironment(page);
    });

    await test.step('Verify that the new variable is in the saved list', async () => {
      await expect(environment.varRowValueLine('host')).toHaveText('https://initial.example.com');
    });

    await test.step('Edit the variable value, save and reopen the environment', async () => {
      await setEnvironmentVariableValue(page, 'host', 'https://updated.example.com');
      await saveActiveEnvironmentTab(page);
      await reopenEnvironment(page);
    });

    await test.step('Verify that the variable shows the new saved value', async () => {
      await expect(environment.varRowValueLine('host')).toHaveText('https://updated.example.com');
    });

    await test.step('Delete the variable, save and reopen the environment', async () => {
      await deleteEnvironmentVariable(page, 'host');
      await saveActiveEnvironmentTab(page);
      await reopenEnvironment(page);
    });

    await test.step('Verify that the variable is gone from the saved list', async () => {
      await expect(environment.varRow('region')).toBeVisible();
      await expect(environment.varRow('host')).toHaveCount(0);
    });
  });

  test('TC-3235: Verify declaring and using a variable in URL', { tag: '@sanity' }, async ({ page }) => {
    const { response } = buildCommonLocators(page);

    await addEnvironmentVariable(page, { name: 'baseUrl', value: 'http://localhost:8081' });
    await saveActiveEnvironmentTab(page);

    await openRequest(page, 'env collection', 'request 1');
    await fillRequestUrl(page, '{{baseUrl}}/query?region=eu', { replace: true });
    await sendRequest(page, 200);

    await test.step('Verify that the response matches the one from the resolved URL', async () => {
      const directResponse = await page.request.get('http://localhost:8081/query?region=eu');
      const expectedLines = JSON.stringify(await directResponse.json(), null, 2).split('\n');
      await expect(response.codeLine()).toHaveText(expectedLines);
    });
  });
});
