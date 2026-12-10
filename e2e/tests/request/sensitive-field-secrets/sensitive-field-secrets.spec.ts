import { test, expect, Page } from '../../../playwright';
import {
  addEnvironmentVariable,
  buildCommonLocators,
  clickSensitiveFieldAction,
  closeEnvironmentPanel,
  configureBearerAuth,
  openEnvironmentConfigTab,
  openRequest,
  readField,
  saveEnvironment,
  saveSecretTo,
  selectEnvironment,
  selectRequestPaneTab,
  setApiKeyValue
} from '../../../pages';

const PLAINTEXT_WARNING = 'Store sensitive info as a secret variable or in a .env file';
const ENVIRONMENT_FIELD_WARNING = 'Mark the environment variable as secret for better security';
const BEARER_FIELD = 'bearer-token';
const API_KEY_FIELD = 'apikey-value';

const requestVariableWarning = (name: string) => (
  `"${name}" is a request variable and is stored in plain text. Move it to an environment as a secret.`
);

const expectSensitiveWarning = async (page: Page, fieldName: string, message: string) => {
  const { codeMirror } = buildCommonLocators(page);
  const warning = codeMirror.sensitiveWarning(fieldName);
  await expect(warning).toBeVisible();
  await warning.hover();
  await expect(codeMirror.sensitiveTooltip(message)).toBeVisible();
};

const expectSecretRowValue = async (page: Page, name: string, value: string) => {
  const { environment } = buildCommonLocators(page);
  await environment.secretsTab().click();
  await expect(environment.varRow(name)).toBeVisible();
  await environment.varRowEyeToggle(name).click();
  await expect(environment.varRowValueLine(name)).toHaveText(value);
};

test.describe('Sensitive field secrets', () => {
  test(
    'TC-8430: Verify the sensitive data warning shows on a request API Key value with a plain value',
    { tag: '@sanity' },
    async ({ pageWithUserData: page }) => {
      await openRequest(page, 'api-key-plain', 'login');
      await setApiKeyValue(page, 'raw-secret');

      await test.step('Verify that the warning tooltip asks to store it as a secret', async () => {
        await expectSensitiveWarning(page, API_KEY_FIELD, PLAINTEXT_WARNING);
      });
    }
  );

  test(
    'TC-8435: Verify the warning appears when a sensitive field uses a request variable',
    { tag: '@sanity' },
    async ({ pageWithUserData: page }) => {
      await openRequest(page, 'request-variable', 'login');
      await configureBearerAuth(page, { token: '{{token}}' });

      await test.step('Verify that the Token field warns that token is a request variable', async () => {
        await expectSensitiveWarning(page, BEARER_FIELD, requestVariableWarning('token'));
      });
    }
  );

  test(
    'TC-8440: Verify no warning shows when a sensitive field uses a secret environment variable',
    { tag: '@sanity' },
    async ({ pageWithUserData: page }) => {
      const { codeMirror, environment } = buildCommonLocators(page);

      await openRequest(page, 'secret-environment', 'login');
      await selectEnvironment(page, 'dev');
      await openEnvironmentConfigTab(page);
      await addEnvironmentVariable(page, { name: 'token', value: 'super-secret', isSecret: true });
      await saveEnvironment(page);
      await expect(environment.savedToast()).toBeVisible();
      await closeEnvironmentPanel(page);
      await openRequest(page, 'secret-environment', 'login');
      await configureBearerAuth(page, { token: '{{token}}' });

      await test.step('Verify that Bearer Token set to only the secret variable does not warn', async () => {
        await expect(codeMirror.sensitiveWarning(BEARER_FIELD)).toHaveCount(0);
      });
    }
  );

  test(
    'TC-8474: Verify a plain value in a sensitive field can be saved as a secret from the warning',
    { tag: '@sanity' },
    async ({ pageWithUserData: page }) => {
      const { codeMirror, secretVariableForm: form, toast } = buildCommonLocators(page);

      await openRequest(page, 'save-as-secret', 'login');
      await selectEnvironment(page, 'dev');
      await configureBearerAuth(page, { token: 'plain-bearer-value' });

      await clickSensitiveFieldAction(page, codeMirror.sensitiveWarning(BEARER_FIELD), BEARER_FIELD);
      await test.step('Verify that Save as secret variable opens a pre-filled form', async () => {
        await expect(form.container()).toBeVisible();
        await expect(form.valueInput()).toHaveValue('plain-bearer-value');
      });

      await form.nameInput().fill('bearerToken');
      await saveSecretTo(page, 'environment');
      await test.step('Verify that the secret is created and the Token field uses it', async () => {
        await expect(toast.byMessage('Secret "bearerToken" created')).toBeVisible();
        await expect.poll(() => readField(page, 'Token')).toBe('{{bearerToken}}');
        await expect(codeMirror.sensitiveWarning(BEARER_FIELD)).toHaveCount(0);
      });

      await openEnvironmentConfigTab(page);
      await test.step('Verify that bearerToken is listed under Secrets with its value', async () => {
        await expectSecretRowValue(page, 'bearerToken', 'plain-bearer-value');
      });
    }
  );

  test(
    'TC-8477: Verify Mark as secret moves a referenced environment variable to Secrets without changing the field',
    { tag: '@sanity' },
    async ({ pageWithUserData: page }) => {
      const { codeMirror, toast } = buildCommonLocators(page);

      await openRequest(page, 'mark-as-secret-field', 'login');
      await selectEnvironment(page, 'dev');
      await selectRequestPaneTab(page, 'Auth');
      await test.step('Verify that the Token field warns about the non-secret environment variable', async () => {
        await expectSensitiveWarning(page, BEARER_FIELD, ENVIRONMENT_FIELD_WARNING);
      });

      await clickSensitiveFieldAction(page, codeMirror.sensitiveWarning(BEARER_FIELD), BEARER_FIELD);
      await test.step('Verify that token is moved to Secrets and the field still holds {{token}}', async () => {
        await expect(toast.byMessage('"token" is moved to Secrets')).toBeVisible();
        await expect.poll(() => readField(page, 'Token')).toBe('{{token}}');
        await expect(codeMirror.sensitiveWarning(BEARER_FIELD)).toHaveCount(0);
      });

      await openEnvironmentConfigTab(page);
      await test.step('Verify that token is under Secrets with its value unchanged', async () => {
        await expectSecretRowValue(page, 'token', 'plain-env-token');
      });
    }
  );

  test(
    'TC-8478: Verify Mark as secret in the environment variables table moves the variable to Secrets',
    { tag: '@sanity' },
    async ({ pageWithUserData: page }) => {
      const { codeMirror, environment, toast } = buildCommonLocators(page);

      await openRequest(page, 'mark-as-secret-table', 'login');
      await selectEnvironment(page, 'dev');
      await openEnvironmentConfigTab(page);
      await clickSensitiveFieldAction(
        page,
        codeMirror.sensitiveWarningIn(environment.varRow('token'), 'token'),
        'token'
      );
      await test.step('Verify that token is listed under Secrets with its value', async () => {
        await expect(toast.byMessage('"token" is moved to Secrets')).toBeVisible();
        await expectSecretRowValue(page, 'token', 'plain-env-token');
      });

      await closeEnvironmentPanel(page);
      await openEnvironmentConfigTab(page);
      await test.step('Verify that closing and reopening environment settings keeps token under Secrets', async () => {
        await environment.secretsTab().click();
        await expect(environment.varRow('token')).toBeVisible();
      });
    }
  );
});
