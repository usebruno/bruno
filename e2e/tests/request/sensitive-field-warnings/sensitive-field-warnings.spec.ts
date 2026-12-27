import { test, expect } from '../../../playwright';
import {
  addEnvironmentVariable,
  buildCommonLocators,
  closeAllCollections,
  closeEnvironmentPanel,
  createCollection,
  createEnvironment,
  createFolder,
  createRequest,
  openCollectionSettings,
  openEnvironmentConfigTab,
  openEnvironmentInSettings,
  openFolderSettings,
  openRequest,
  saveEnvironment,
  saveFolderSettings,
  saveRequest,
  selectAuthMode,
  selectCollectionPaneTab,
  selectEnvironment,
  selectfolderPaneTab,
  selectRequestPaneTab,
  writeFieldValue,
  setApiKeyValue
} from '../../../pages';
import { addVarsRow } from '../../../pages/request/vars';
import {
  AUTH_MODE_LABELS,
  PLAINTEXT_WARNING,
  ENVIRONMENT_FIELD_WARNING,
  requestVariableWarning
} from '../../../constants';

const ENVIRONMENT_ROW_WARNING = 'This variable is used in sensitive fields. Add it as a secret for security';

const plainVariableRowWarning = (name: string) => (
  `"${name}" is used in a sensitive field and is stored in plain text. Move it to an environment as a secret.`
);

test.describe('Sensitive field warnings', () => {
  test.afterEach(async ({ page }) => {
    await closeAllCollections(page);
  });

  test(
    'TC-8430: Verify the sensitive data warning shows on a request API Key value with a plain value, and not on the key name',
    { tag: '@sanity' },
    async ({ page, createTmpDir }) => {
      const collectionName = 'sensitive-plaintext-api-key';

      await test.step('Create a collection and a request', async () => {
        await createCollection(page, collectionName, await createTmpDir(collectionName));
        await createRequest(page, 'login', collectionName);
      });

      await test.step('Type a plaintext API key value', async () => {
        await openRequest(page, collectionName, 'login');
        await setApiKeyValue(page, 'raw-secret');
      });

      await test.step('The value warns and the key name does not', async () => {
        const { codeMirror } = buildCommonLocators(page);
        await expect(codeMirror.sensitiveWarning('apikey-value')).toBeVisible();
        await codeMirror.sensitiveWarning('apikey-value').hover();
        await expect(codeMirror.sensitiveTooltip(PLAINTEXT_WARNING)).toBeVisible();
        await expect(codeMirror.sensitiveWarning('apikey-key')).toHaveCount(0);
      });
    }
  );

  test('an unknown variable name does not warn', async ({ page, createTmpDir }) => {
    const collectionName = 'sensitive-unknown-variable';

    await test.step('Create a collection and a request', async () => {
      await createCollection(page, collectionName, await createTmpDir(collectionName));
      await createRequest(page, 'login', collectionName);
    });

    await test.step('Set the API key value to a name that is not saved', async () => {
      await openRequest(page, collectionName, 'login');
      await setApiKeyValue(page, '{{process.env.TOKEN}}');
    });

    await test.step('No warning is shown', async () => {
      const { codeMirror } = buildCommonLocators(page);
      await expect(codeMirror.sensitiveWarning('apikey-value')).toHaveCount(0);
    });
  });

  test('a secret environment variable stays quiet unless the field also contains plaintext', async ({ page, createTmpDir }) => {
    const collectionName = 'sensitive-secret-environment';
    const { codeMirror, environment } = buildCommonLocators(page);

    await test.step('Create a collection with a secret token', async () => {
      await createCollection(page, collectionName, await createTmpDir(collectionName));
      await createEnvironment(page, 'dev', 'collection');
      await addEnvironmentVariable(page, { name: 'token', value: 'super-secret', isSecret: true });
      await saveEnvironment(page);
      await expect(environment.savedToast()).toBeVisible();
      await closeEnvironmentPanel(page);
      await createRequest(page, 'login', collectionName);
    });

    await test.step('A value that is only the secret variable does not warn', async () => {
      await openRequest(page, collectionName, 'login');
      await setApiKeyValue(page, '{{token}}');
      await expect(codeMirror.sensitiveWarning('apikey-value')).toHaveCount(0);
    });

    await test.step('Text outside the braces warns', async () => {
      await writeFieldValue(page, 'Value', 'Bearer {{token}}');
      await expect(codeMirror.sensitiveWarning('apikey-value')).toBeVisible();
      await codeMirror.sensitiveWarning('apikey-value').hover();
      await expect(codeMirror.sensitiveTooltip(PLAINTEXT_WARNING)).toBeVisible();
    });
  });

  test('a request variable used by a sensitive field warns on the field and on its Vars row', async ({ page, createTmpDir }) => {
    const collectionName = 'sensitive-request-variable';
    const { codeMirror, table } = buildCommonLocators(page);

    await test.step('Create a request variable named token', async () => {
      await createCollection(page, collectionName, await createTmpDir(collectionName));
      await createRequest(page, 'login', collectionName);
      await openRequest(page, collectionName, 'login');
      await selectRequestPaneTab(page, 'Vars');
      await addVarsRow(page, 'request-vars-req', 'token', 'from-request');
      await saveRequest(page);
    });

    await test.step('Use that variable as the API key value', async () => {
      await openRequest(page, collectionName, 'login');
      await setApiKeyValue(page, '{{token}}');
      await expect(codeMirror.sensitiveWarning('apikey-value')).toBeVisible();
      await codeMirror.sensitiveWarning('apikey-value').hover();
      await expect(codeMirror.sensitiveTooltip(requestVariableWarning('token'))).toBeVisible();
    });

    await test.step('The Pre Request row shows the same warning', async () => {
      await selectRequestPaneTab(page, 'Vars');
      const rowWarning = codeMirror.sensitiveWarningIn(table('request-vars-req').rowByName('token'), 'token');
      await expect(rowWarning).toBeVisible();
      await rowWarning.hover();
      await expect(codeMirror.sensitiveTooltip(plainVariableRowWarning('token'))).toBeVisible();
    });
  });

  test('a non-secret environment variable wins over a collection variable', async ({ page, createTmpDir }) => {
    const collectionName = 'sensitive-environment-wins';
    const { codeMirror, environment, table, varsPanel } = buildCommonLocators(page);

    await test.step('Save a plaintext environment token and a collection token', async () => {
      await createCollection(page, collectionName, await createTmpDir(collectionName));
      await createRequest(page, 'login', collectionName);
      await createEnvironment(page, 'dev', 'collection');
      await addEnvironmentVariable(page, { name: 'token', value: 'from-env', isSecret: false });
      await saveEnvironment(page);
      await closeEnvironmentPanel(page);

      await openCollectionSettings(page, collectionName);
      await selectCollectionPaneTab(page, 'vars');
      await addVarsRow(page, 'collection-vars-req', 'token', 'from-collection');
      await varsPanel('collection').saveButton().click();
    });

    await test.step('The API key field warns about the environment variable', async () => {
      await openRequest(page, collectionName, 'login');
      await setApiKeyValue(page, '{{token}}');
      await expect(codeMirror.sensitiveWarning('apikey-value')).toBeVisible();
      await codeMirror.sensitiveWarning('apikey-value').hover();
      await expect(codeMirror.sensitiveTooltip(ENVIRONMENT_FIELD_WARNING)).toBeVisible();
    });

    await test.step('The environment row is flagged and the collection row is not', async () => {
      await openEnvironmentConfigTab(page);
      const environmentWarning = codeMirror.sensitiveWarningIn(environment.varRow('token'), 'token');
      await expect(environmentWarning).toBeVisible();
      await environmentWarning.hover();
      await expect(codeMirror.sensitiveTooltip(ENVIRONMENT_ROW_WARNING)).toBeVisible();

      await openCollectionSettings(page, collectionName);
      await selectCollectionPaneTab(page, 'vars');
      await expect(codeMirror.sensitiveWarningIn(table('collection-vars-req').container(), 'token')).toHaveCount(0);
    });
  });

  test('a collection variable used in collection auth warns on its Vars row when no request inherits the auth', async ({ page, createTmpDir }) => {
    const collectionName = 'sensitive-collection-auth-variable';
    const { codeMirror, table, varsPanel } = buildCommonLocators(page);

    await test.step('Use a collection variable in the collection API key', async () => {
      await createCollection(page, collectionName, await createTmpDir(collectionName));
      await openCollectionSettings(page, collectionName);
      await selectCollectionPaneTab(page, 'vars');
      await addVarsRow(page, 'collection-vars-req', 'token', 'from-collection');
      await varsPanel('collection').saveButton().click();

      await selectCollectionPaneTab(page, 'auth');
      await selectAuthMode(page, AUTH_MODE_LABELS.APIKEY);
      await writeFieldValue(page, 'Value', '{{token}}');
    });

    await test.step('The collection Vars row warns', async () => {
      await selectCollectionPaneTab(page, 'vars');
      const rowWarning = codeMirror.sensitiveWarningIn(table('collection-vars-req').rowByName('token'), 'token');
      await expect(rowWarning).toBeVisible();
      await rowWarning.hover();
      await expect(codeMirror.sensitiveTooltip(plainVariableRowWarning('token'))).toBeVisible();
    });
  });

  test('a folder variable used in folder auth warns on its Vars row when no request inherits the auth', async ({ page, createTmpDir }) => {
    const collectionName = 'sensitive-folder-auth-variable';
    const { codeMirror, table, varsPanel } = buildCommonLocators(page);

    await test.step('Use a folder variable in the folder API key', async () => {
      await createCollection(page, collectionName, await createTmpDir(collectionName));
      await createFolder(page, 'api', collectionName);
      await openFolderSettings(page, collectionName, 'api');
      await selectfolderPaneTab(page, 'vars');
      await addVarsRow(page, 'folder-vars-req', 'token', 'from-folder');
      await varsPanel('folder').saveButton().click();

      await selectfolderPaneTab(page, 'auth');
      await selectAuthMode(page, AUTH_MODE_LABELS.APIKEY);
      await writeFieldValue(page, 'Value', '{{token}}');
      await saveFolderSettings(page);
    });

    await test.step('The folder Vars row warns', async () => {
      await selectfolderPaneTab(page, 'vars');
      const rowWarning = codeMirror.sensitiveWarningIn(table('folder-vars-req').rowByName('token'), 'token');
      await expect(rowWarning).toBeVisible();
      await rowWarning.hover();
      await expect(codeMirror.sensitiveTooltip(plainVariableRowWarning('token'))).toBeVisible();
    });
  });

  test('an environment row warns only while that environment is selected', async ({ page, createTmpDir }) => {
    const collectionName = 'sensitive-environment-not-selected';
    const { codeMirror, environment, table, varsPanel } = buildCommonLocators(page);

    await test.step('Save a plaintext environment token and a collection token used by the API key', async () => {
      await createCollection(page, collectionName, await createTmpDir(collectionName));
      await createRequest(page, 'login', collectionName);
      await createEnvironment(page, 'dev', 'collection');
      await addEnvironmentVariable(page, { name: 'token', value: 'from-env', isSecret: false });
      await saveEnvironment(page);
      await closeEnvironmentPanel(page);

      await openCollectionSettings(page, collectionName);
      await selectCollectionPaneTab(page, 'vars');
      await addVarsRow(page, 'collection-vars-req', 'token', 'from-collection');
      await varsPanel('collection').saveButton().click();

      await openRequest(page, collectionName, 'login');
      await setApiKeyValue(page, '{{token}}');
    });

    await test.step('With dev selected, the environment row warns', async () => {
      await openEnvironmentConfigTab(page);
      await expect(codeMirror.sensitiveWarningIn(environment.varRow('token'), 'token')).toBeVisible();
      await closeEnvironmentPanel(page);
    });

    await test.step('With no environment selected, the environment row does not warn', async () => {
      await openRequest(page, collectionName, 'login');
      await selectEnvironment(page, 'No Environment');
      await openEnvironmentConfigTab(page);
      await openEnvironmentInSettings(page, 'dev');
      await expect(environment.varRow('token')).toBeVisible();
      await expect(codeMirror.sensitiveWarningIn(environment.varRow('token'), 'token')).toHaveCount(0);
    });

    await test.step('With no environment selected, the collection Vars row warns', async () => {
      await openCollectionSettings(page, collectionName);
      await selectCollectionPaneTab(page, 'vars');
      await expect(codeMirror.sensitiveWarningIn(table('collection-vars-req').rowByName('token'), 'token')).toBeVisible();
    });
  });
});
