import path from 'path';
import { test, expect } from '../../../playwright';
import {
  buildCommonLocators,
  clickSensitiveFieldAction,
  closeAllCollections,
  closeEnvironmentPanel,
  openCollectionFromDialog,
  openEnvironmentConfigTab,
  openRequest,
  readField,
  saveSecretTo,
  selectEnvironment,
  selectRequestPaneTab,
  writeFieldValue,
  revealSecretRowValue
} from '../../../pages';
import { ENVIRONMENT_FIELD_WARNING, requestVariableWarning } from '../../../constants';

const BEARER_FIELD = 'bearer-token';

test.describe('Sensitive field secrets', () => {
  test.afterEach(async ({ page }) => {
    await closeAllCollections(page);
  });

  test(
    'TC-8435: Verify the warning appears when a sensitive field uses a request variable',
    { tag: '@sanity' },
    async ({ page, electronApp, collectionFixturePath }) => {
      const { codeMirror } = buildCommonLocators(page);

      await openCollectionFromDialog(page, electronApp, path.join(collectionFixturePath!, 'request-variable'));
      await openRequest(page, 'request-variable', 'login');
      await selectRequestPaneTab(page, 'Auth');

      await test.step('Verify that the Token field warns that token is a request variable', async () => {
        await expect(codeMirror.sensitiveWarning(BEARER_FIELD)).toBeVisible();
        await codeMirror.sensitiveWarning(BEARER_FIELD).hover();
        await expect(codeMirror.sensitiveTooltip(requestVariableWarning('token'))).toBeVisible();
      });
    }
  );

  test(
    'TC-8440: Verify no warning shows when a sensitive field uses a secret environment variable',
    { tag: '@sanity' },
    async ({ page, electronApp, collectionFixturePath }) => {
      const { codeMirror } = buildCommonLocators(page);

      await openCollectionFromDialog(page, electronApp, path.join(collectionFixturePath!, 'secret-environment'));
      await openRequest(page, 'secret-environment', 'login');
      await selectEnvironment(page, 'dev');
      await selectRequestPaneTab(page, 'Auth');

      await test.step('Verify that Bearer Token set to only the secret variable does not warn', async () => {
        await expect(codeMirror.sensitiveWarning(BEARER_FIELD)).toHaveCount(0);
      });

      await test.step('Verify that a value mixing text with the secret variable warns', async () => {
        await writeFieldValue(page, 'Token', 'Bearer {{token}}');
        await expect(codeMirror.sensitiveWarning(BEARER_FIELD)).toBeVisible();
      });
    }
  );

  test(
    'TC-8474: Verify a plain value in a sensitive field can be saved as a secret from the warning',
    { tag: '@sanity' },
    async ({ page, electronApp, collectionFixturePath }) => {
      const { codeMirror, environment, secretVariableForm: form } = buildCommonLocators(page);

      await openCollectionFromDialog(page, electronApp, path.join(collectionFixturePath!, 'save-as-secret'));
      await openRequest(page, 'save-as-secret', 'login');
      await selectEnvironment(page, 'dev');
      await selectRequestPaneTab(page, 'Auth');

      await clickSensitiveFieldAction(page, codeMirror.sensitiveWarning(BEARER_FIELD), BEARER_FIELD);
      await test.step('Verify that Save as secret variable opens a pre-filled, editable form', async () => {
        await expect(form.nameInput()).not.toHaveValue('');
        await expect(form.nameInput()).toBeEditable();
        await expect(form.valueInput()).toHaveValue('plain-bearer-value');
        await expect(form.valueInput()).toBeEditable();
        await expect(form.target('environment')).toBeVisible();
      });

      await form.nameInput().fill('bearerToken');
      await saveSecretTo(page, 'environment');
      await test.step('Verify that the Token field uses the new secret', async () => {
        await expect.poll(() => readField(page, 'Token')).toBe('{{bearerToken}}');
        await expect(codeMirror.sensitiveWarning(BEARER_FIELD)).toHaveCount(0);
      });

      await openEnvironmentConfigTab(page);
      await revealSecretRowValue(page, 'bearerToken');
      await expect(environment.varRowValueLine('bearerToken')).toHaveText('plain-bearer-value');
    }
  );

  test(
    'TC-8477: Verify Mark as secret moves a referenced environment variable to Secrets without changing the field',
    { tag: '@sanity' },
    async ({ page, electronApp, collectionFixturePath }) => {
      const { codeMirror, environment } = buildCommonLocators(page);

      await openCollectionFromDialog(page, electronApp, path.join(collectionFixturePath!, 'mark-as-secret'));
      await openRequest(page, 'mark-as-secret', 'login');
      await selectEnvironment(page, 'dev');
      await selectRequestPaneTab(page, 'Auth');
      await test.step('Verify that the Token field warns about the non-secret environment variable', async () => {
        await expect(codeMirror.sensitiveWarning(BEARER_FIELD)).toBeVisible();
        await codeMirror.sensitiveWarning(BEARER_FIELD).hover();
        await expect(codeMirror.sensitiveTooltip(ENVIRONMENT_FIELD_WARNING)).toBeVisible();
      });

      await clickSensitiveFieldAction(page, codeMirror.sensitiveWarning(BEARER_FIELD), BEARER_FIELD);
      await test.step('Verify that the Token field still holds {{token}} and the warning is gone', async () => {
        await expect.poll(() => readField(page, 'Token')).toBe('{{token}}');
        await expect(codeMirror.sensitiveWarning(BEARER_FIELD)).toHaveCount(0);
      });

      await openEnvironmentConfigTab(page);
      await revealSecretRowValue(page, 'token');
      await expect(environment.varRowValueLine('token')).toHaveText('plain-env-token');
    }
  );

  test(
    'TC-8478: Verify Mark as secret in the environment variables table moves the variable to Secrets',
    { tag: '@sanity' },
    async ({ page, electronApp, collectionFixturePath }) => {
      const { codeMirror, environment } = buildCommonLocators(page);

      await openCollectionFromDialog(page, electronApp, path.join(collectionFixturePath!, 'mark-as-secret'));
      await openRequest(page, 'mark-as-secret', 'login');
      await selectEnvironment(page, 'dev');
      await openEnvironmentConfigTab(page);
      await clickSensitiveFieldAction(
        page,
        codeMirror.sensitiveWarningIn(environment.varRow('tableToken'), 'tableToken'),
        'tableToken'
      );
      await revealSecretRowValue(page, 'tableToken');
      await expect(environment.varRowValueLine('tableToken')).toHaveText('plain-table-token');

      await test.step('Verify that closing and reopening environment settings keeps tableToken under Secrets', async () => {
        await closeEnvironmentPanel(page);
        await openRequest(page, 'mark-as-secret', 'table-auth');
        await openEnvironmentConfigTab(page);
        await environment.secretsTab().click();
        await expect(environment.varRow('tableToken')).toBeVisible();
      });
    }
  );
});
